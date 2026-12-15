import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { classifyPrismaMigrateFailure } from './prismaDeployClassifier';

interface IndexDef {
  unique: boolean;
  columns: string[];
}

interface ForeignKeyDef {
  columns: string[];
  refTable: string;
  refColumns: string[];
  onDelete: string;
  onUpdate: string;
}

interface TableState {
  columns: Map<string, string>;
  primaryKey: string[];
  indexes: Map<string, IndexDef>;
  foreignKeys: Map<string, ForeignKeyDef>;
}

interface SchemaState {
  tables: Map<string, TableState>;
  globalForeignKeys: Map<string, string>; // fkName -> tableName (MySQL InnoDB requires schema-unique FK names)
}

function stripSqlComments(sql: string): string {
  const lines = sql.split(/\r?\n/);
  const cleaned: string[] = [];
  for (const line of lines) {
    // Strip `-- ...` line comments outside string literals
    let inSingle = false;
    let inBacktick = false;
    let cutIndex = -1;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === "'" && !inBacktick && line[i - 1] !== '\\') {
        inSingle = !inSingle;
      } else if (ch === '`' && !inSingle) {
        inBacktick = !inBacktick;
      } else if (!inSingle && !inBacktick && ch === '-' && line[i + 1] === '-') {
        cutIndex = i;
        break;
      }
    }
    cleaned.push(cutIndex >= 0 ? line.slice(0, cutIndex) : line);
  }
  return cleaned.join('\n');
}

function splitSqlStatements(sql: string): string[] {
  const cleaned = stripSqlComments(sql);
  const statements: string[] = [];
  let current = '';
  let inSingle = false;
  let inBacktick = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === "'" && !inBacktick && cleaned[i - 1] !== '\\') {
      inSingle = !inSingle;
      current += ch;
    } else if (ch === '`' && !inSingle) {
      inBacktick = !inBacktick;
      current += ch;
    } else if (ch === ';' && !inSingle && !inBacktick) {
      const trimmed = current.trim();
      if (trimmed.length > 0) {
        statements.push(trimmed);
      }
      current = '';
    } else {
      current += ch;
    }
  }

  const trailing = current.trim();
  if (trailing.length > 0) {
    statements.push(trailing);
  }
  return statements;
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let inSingle = false;
  let inBacktick = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === "'" && !inBacktick && input[i - 1] !== '\\') {
      inSingle = !inSingle;
      current += ch;
    } else if (ch === '`' && !inSingle) {
      inBacktick = !inBacktick;
      current += ch;
    } else if (!inSingle && !inBacktick) {
      if (ch === '(') {
        depth += 1;
        current += ch;
      } else if (ch === ')') {
        depth -= 1;
        current += ch;
      } else if (ch === ',' && depth === 0) {
        const trimmed = current.trim();
        if (trimmed) parts.push(trimmed);
        current = '';
      } else {
        current += ch;
      }
    } else {
      current += ch;
    }
  }

  const trailing = current.trim();
  if (trailing) parts.push(trailing);
  return parts;
}

function parseColumnList(raw: string): string[] {
  return raw
    .split(',')
    .map((part) => part.trim().replace(/^`|`$/g, '').replace(/\(\d+\)$/, ''))
    .filter(Boolean);
}

function hasSupportingIndex(table: TableState, fkColumns: string[]): boolean {
  const matchesPrefix = (cols: string[]): boolean => {
    if (cols.length < fkColumns.length) return false;
    return fkColumns.every((col, idx) => cols[idx] === col);
  };

  if (matchesPrefix(table.primaryKey)) {
    return true;
  }

  for (const idx of table.indexes.values()) {
    if (matchesPrefix(idx.columns)) {
      return true;
    }
  }
  return false;
}

function extractEnumValues(colDef: string): string[] | null {
  const match = colDef.match(/ENUM\s*\(([^)]+)\)/i);
  if (!match) return null;
  const values: string[] = [];
  const regex = /'((?:[^'\\]|\\.)*)'/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(match[1])) !== null) {
    values.push(m[1]);
  }
  return values;
}

function applySqlToSchema(
  state: SchemaState,
  sql: string,
  sourceLabel: string,
  options: { enforceTidbStrictDdl?: boolean } = {}
): void {
  const statements = splitSqlStatements(sql);

  for (let stmtIndex = 0; stmtIndex < statements.length; stmtIndex += 1) {
    const stmt = statements[stmtIndex];
    const loc = `${sourceLabel} (statement #${stmtIndex + 1})`;

    // Ignore DML statements (e.g. safe data migration UPDATE statements)
    if (/^(?:UPDATE|INSERT|DELETE|SET)\b/i.test(stmt)) {
      continue;
    }

    // CREATE TABLE
    const createMatch = stmt.match(/^CREATE\s+TABLE\s+`([^`]+)`\s*\(([\s\S]+)\)\s*[^)]*$/i);
    if (createMatch) {
      const tableName = createMatch[1];
      const body = createMatch[2];
      assert.ok(
        !state.tables.has(tableName),
        `${loc}: MySQL 1050 — Duplicate table '${tableName}'`
      );

      const table: TableState = {
        columns: new Map(),
        primaryKey: [],
        indexes: new Map(),
        foreignKeys: new Map(),
      };

      const entries = splitTopLevelCommas(body);
      for (const entry of entries) {
        const pkMatch = entry.match(/^PRIMARY\s+KEY\s*\(([^)]+)\)/i);
        if (pkMatch) {
          table.primaryKey = parseColumnList(pkMatch[1]);
          continue;
        }

        const uniqueIdxMatch = entry.match(/^UNIQUE\s+INDEX\s+`([^`]+)`\s*\(([^)]+)\)/i);
        if (uniqueIdxMatch) {
          const idxName = uniqueIdxMatch[1];
          assert.ok(
            !table.indexes.has(idxName),
            `${loc}: MySQL 1061 — Duplicate index '${idxName}' on '${tableName}'`
          );
          table.indexes.set(idxName, {
            unique: true,
            columns: parseColumnList(uniqueIdxMatch[2]),
          });
          continue;
        }

        const idxMatch = entry.match(/^INDEX\s+`([^`]+)`\s*\(([^)]+)\)/i);
        if (idxMatch) {
          const idxName = idxMatch[1];
          assert.ok(
            !table.indexes.has(idxName),
            `${loc}: MySQL 1061 — Duplicate index '${idxName}' on '${tableName}'`
          );
          table.indexes.set(idxName, {
            unique: false,
            columns: parseColumnList(idxMatch[2]),
          });
          continue;
        }

        const inlineFkMatch = entry.match(
          /^CONSTRAINT\s+`([^`]+)`\s+FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+`([^`]+)`\s*\(([^)]+)\)(?:\s+ON\s+DELETE\s+(RESTRICT|CASCADE|SET NULL|NO ACTION))?(?:\s+ON\s+UPDATE\s+(RESTRICT|CASCADE|SET NULL|NO ACTION))?$/i
        );
        if (inlineFkMatch) {
          const fkName = inlineFkMatch[1];
          const cols = parseColumnList(inlineFkMatch[2]);
          const refTable = inlineFkMatch[3];
          const refCols = parseColumnList(inlineFkMatch[4]);
          const onDelete = (inlineFkMatch[5] || 'RESTRICT').toUpperCase();
          const onUpdate = (inlineFkMatch[6] || 'RESTRICT').toUpperCase();

          assert.ok(
            !state.globalForeignKeys.has(fkName),
            `${loc}: MySQL 1826 — Duplicate foreign key constraint name '${fkName}'`
          );
          for (const col of cols) {
            assert.ok(
              table.columns.has(col),
              `${loc}: MySQL 1215 — Inline FK '${fkName}' references missing column '${tableName}.${col}'`
            );
          }
          const targetTable = state.tables.get(refTable);
          assert.ok(
            targetTable,
            `${loc}: MySQL 1215 — Inline FK '${fkName}' references missing table '${refTable}'`
          );
          for (const refCol of refCols) {
            assert.ok(
              targetTable.columns.has(refCol),
              `${loc}: MySQL 1215 — Inline FK '${fkName}' references missing column '${refTable}.${refCol}'`
            );
          }

          if (!hasSupportingIndex(table, cols) && !table.indexes.has(fkName)) {
            table.indexes.set(fkName, { unique: false, columns: cols });
          }

          table.foreignKeys.set(fkName, {
            columns: cols,
            refTable,
            refColumns: refCols,
            onDelete,
            onUpdate,
          });
          state.globalForeignKeys.set(fkName, tableName);
          continue;
        }

        const colMatch = entry.match(/^`([^`]+)`\s+([\s\S]+)$/);
        if (colMatch) {
          const colName = colMatch[1];
          assert.ok(
            !table.columns.has(colName),
            `${loc}: MySQL 1060 — Duplicate column '${colName}' on '${tableName}'`
          );
          table.columns.set(colName, colMatch[2].trim().replace(/\s+/g, ' '));
          continue;
        }

        assert.fail(`${loc}: Unrecognized CREATE TABLE clause in '${tableName}': ${entry}`);
      }

      assert.ok(
        table.primaryKey.length > 0,
        `${loc}: MySQL 3750 — Table '${tableName}' lacks explicit PRIMARY KEY (required by Oracle MySQL HeatWave)`
      );

      state.tables.set(tableName, table);
      continue;
    }

    // CREATE [UNIQUE] INDEX ... ON `table` (...)
    const createIndexMatch = stmt.match(
      /^CREATE\s+(UNIQUE\s+)?INDEX\s+`([^`]+)`\s+ON\s+`([^`]+)`\s*\(([^)]+)\)/i
    );
    if (createIndexMatch) {
      const unique = Boolean(createIndexMatch[1]);
      const idxName = createIndexMatch[2];
      const tableName = createIndexMatch[3];
      const cols = parseColumnList(createIndexMatch[4]);
      const table = state.tables.get(tableName);
      assert.ok(table, `${loc}: CREATE INDEX targets missing table '${tableName}'`);
      assert.ok(
        !table.indexes.has(idxName),
        `${loc}: MySQL 1061 — Duplicate index '${idxName}' on '${tableName}'`
      );
      for (const col of cols) {
        assert.ok(
          table.columns.has(col),
          `${loc}: Index '${idxName}' references missing column '${tableName}.${col}'`
        );
      }
      table.indexes.set(idxName, { unique, columns: cols });
      continue;
    }

    // ALTER TABLE `table` ...
    const alterMatch = stmt.match(/^ALTER\s+TABLE\s+`([^`]+)`\s+([\s\S]+)$/i);
    if (alterMatch) {
      const tableName = alterMatch[1];
      const table = state.tables.get(tableName);
      assert.ok(table, `${loc}: ALTER TABLE targets missing table '${tableName}'`);

      const clauses = splitTopLevelCommas(alterMatch[2]);
      if (options.enforceTidbStrictDdl) {
        assert.equal(
          clauses.length,
          1,
          `${loc}: TiDB compatibility — ALTER TABLE on '${tableName}' must contain a single schema-change operation (found ${clauses.length} clauses)`
        );
      }
      const droppedFksInThisAlter = new Set<string>();

      for (const clause of clauses) {
        // DROP FOREIGN KEY
        const dropFkMatch = clause.match(/^DROP\s+FOREIGN\s+KEY\s+`([^`]+)`$/i);
        if (dropFkMatch) {
          const fkName = dropFkMatch[1];
          assert.ok(
            table.foreignKeys.has(fkName),
            `${loc}: MySQL 1091 — Cannot DROP FOREIGN KEY '${fkName}' on '${tableName}' (does not exist)`
          );
          table.foreignKeys.delete(fkName);
          state.globalForeignKeys.delete(fkName);
          droppedFksInThisAlter.add(fkName);
          continue;
        }

        // ADD CONSTRAINT `fk` FOREIGN KEY (`col`) REFERENCES `refTable`(`refCol`) ...
        const addFkMatch = clause.match(
          /^ADD\s+CONSTRAINT\s+`([^`]+)`\s+FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+`([^`]+)`\s*\(([^)]+)\)(?:\s+ON\s+DELETE\s+(RESTRICT|CASCADE|SET NULL|NO ACTION))?(?:\s+ON\s+UPDATE\s+(RESTRICT|CASCADE|SET NULL|NO ACTION))?$/i
        );
        if (addFkMatch) {
          const fkName = addFkMatch[1];
          const cols = parseColumnList(addFkMatch[2]);
          const refTable = addFkMatch[3];
          const refCols = parseColumnList(addFkMatch[4]);
          const onDelete = (addFkMatch[5] || 'RESTRICT').toUpperCase();
          const onUpdate = (addFkMatch[6] || 'RESTRICT').toUpperCase();

          // MySQL 8.0/8.4 InnoDB rejects dropping and adding the same FK constraint name in a single ALTER TABLE!
          assert.ok(
            !droppedFksInThisAlter.has(fkName),
            `${loc}: MySQL 1826 — Cannot DROP and ADD foreign key '${fkName}' in the same ALTER TABLE statement`
          );
          assert.ok(
            !state.globalForeignKeys.has(fkName),
            `${loc}: MySQL 1826 — Duplicate foreign key constraint name '${fkName}' (already exists on '${state.globalForeignKeys.get(fkName)}')`
          );

          for (const col of cols) {
            assert.ok(
              table.columns.has(col),
              `${loc}: MySQL 1215 — FK '${fkName}' references missing local column '${tableName}.${col}'`
            );
          }

          const targetTable = state.tables.get(refTable);
          assert.ok(
            targetTable,
            `${loc}: MySQL 1215 — FK '${fkName}' references missing table '${refTable}'`
          );
          for (const refCol of refCols) {
            assert.ok(
              targetTable.columns.has(refCol),
              `${loc}: MySQL 1215 — FK '${fkName}' references missing column '${refTable}.${refCol}'`
            );
          }

          // MySQL InnoDB automatically creates an implicit index named after the FK if no supporting index exists
          if (!hasSupportingIndex(table, cols) && !table.indexes.has(fkName)) {
            table.indexes.set(fkName, { unique: false, columns: cols });
          }

          table.foreignKeys.set(fkName, {
            columns: cols,
            refTable,
            refColumns: refCols,
            onDelete,
            onUpdate,
          });
          state.globalForeignKeys.set(fkName, tableName);
          continue;
        }

        // DROP INDEX
        const dropIdxMatch = clause.match(/^DROP\s+INDEX\s+`([^`]+)`$/i);
        if (dropIdxMatch) {
          const idxName = dropIdxMatch[1];
          assert.ok(
            table.indexes.has(idxName),
            `${loc}: MySQL 1091 — Cannot DROP INDEX '${idxName}' on '${tableName}' (does not exist)`
          );
          table.indexes.delete(idxName);
          // Verify MySQL 1553: every remaining FK on this table must still have a supporting index
          for (const [fkName, fkDef] of table.foreignKeys.entries()) {
            assert.ok(
              hasSupportingIndex(table, fkDef.columns),
              `${loc}: MySQL 1553 — Dropping index '${idxName}' on '${tableName}' breaks supporting index for active FK '${fkName}'`
            );
          }
          continue;
        }

        // ADD [UNIQUE] INDEX
        const addIdxMatch = clause.match(/^ADD\s+(UNIQUE\s+)?INDEX\s+`([^`]+)`\s*\(([^)]+)\)$/i);
        if (addIdxMatch) {
          const unique = Boolean(addIdxMatch[1]);
          const idxName = addIdxMatch[2];
          const cols = parseColumnList(addIdxMatch[3]);
          assert.ok(
            !table.indexes.has(idxName),
            `${loc}: MySQL 1061 — Duplicate index '${idxName}' on '${tableName}'`
          );
          for (const col of cols) {
            assert.ok(
              table.columns.has(col),
              `${loc}: Index '${idxName}' references missing column '${tableName}.${col}'`
            );
          }
          table.indexes.set(idxName, { unique, columns: cols });
          continue;
        }

        // DROP COLUMN
        const dropColMatch = clause.match(/^DROP\s+COLUMN\s+`([^`]+)`$/i);
        if (dropColMatch) {
          const colName = dropColMatch[1];
          assert.ok(
            table.columns.has(colName),
            `${loc}: MySQL 1091 — Cannot DROP COLUMN '${colName}' on '${tableName}' (does not exist)`
          );
          for (const [fkName, fkDef] of table.foreignKeys.entries()) {
            assert.ok(
              !fkDef.columns.includes(colName),
              `${loc}: Cannot DROP COLUMN '${tableName}.${colName}' while referenced by FK '${fkName}'`
            );
          }
          if (options.enforceTidbStrictDdl) {
            for (const [idxName, idxDef] of table.indexes.entries()) {
              assert.ok(
                !idxDef.columns.includes(colName),
                `${loc}: TiDB compatibility — Cannot DROP COLUMN '${tableName}.${colName}' while covered by index '${idxName}'`
              );
            }
          }
          table.columns.delete(colName);
          continue;
        }

        // ADD COLUMN
        const addColMatch = clause.match(/^ADD\s+COLUMN\s+`([^`]+)`\s+([\s\S]+)$/i);
        if (addColMatch) {
          const colName = addColMatch[1];
          assert.ok(
            !table.columns.has(colName),
            `${loc}: MySQL 1060 — Duplicate column '${colName}' on '${tableName}'`
          );
          const colDef = addColMatch[2].trim().replace(/\s+/g, ' ');
          const afterMatch = colDef.match(/\bAFTER\s+`([^`]+)`/i);
          if (afterMatch) {
            assert.ok(
              table.columns.has(afterMatch[1]),
              `${loc}: MySQL/TiDB 1054 — AFTER references missing column '${tableName}.${afterMatch[1]}'`
            );
          }
          table.columns.set(colName, colDef);
          continue;
        }

        // CHANGE COLUMN `old` `new` <def>
        const changeColMatch = clause.match(
          /^CHANGE\s+(?:COLUMN\s+)?`([^`]+)`\s+`([^`]+)`\s+([\s\S]+)$/i
        );
        if (changeColMatch) {
          const oldCol = changeColMatch[1];
          const newCol = changeColMatch[2];
          const newDef = changeColMatch[3].trim().replace(/\s+/g, ' ');
          assert.ok(
            table.columns.has(oldCol),
            `${loc}: MySQL 1054 — Cannot CHANGE missing column '${oldCol}' on '${tableName}'`
          );
          if (oldCol !== newCol) {
            assert.ok(
              !table.columns.has(newCol),
              `${loc}: MySQL 1060 — Cannot rename '${oldCol}' to existing column '${newCol}' on '${tableName}'`
            );
            table.columns.delete(oldCol);
          }
          table.columns.set(newCol, newDef);
          continue;
        }

        // MODIFY COLUMN
        const modColMatch = clause.match(/^MODIFY\s+(?:COLUMN\s+)?`([^`]+)`\s+([\s\S]+)$/i);
        if (modColMatch) {
          const colName = modColMatch[1];
          assert.ok(
            table.columns.has(colName),
            `${loc}: MySQL 1054 — Cannot MODIFY missing column '${colName}' on '${tableName}'`
          );
          const prevDef = table.columns.get(colName)!;
          const nextDef = modColMatch[2].trim().replace(/\s+/g, ' ');

          if (options.enforceTidbStrictDdl) {
            for (const [idxName, idxDef] of table.indexes.entries()) {
              assert.ok(
                !idxDef.columns.includes(colName),
                `${loc}: TiDB Error 8200 — Cannot MODIFY COLUMN '${tableName}.${colName}' while covered by index '${idxName}' (drop index first or use column swap)`
              );
            }

            const prevVarchar = prevDef.match(/VARCHAR\s*\(\s*(\d+)\s*\)/i);
            const nextVarchar = nextDef.match(/VARCHAR\s*\(\s*(\d+)\s*\)/i);
            if (prevVarchar && nextVarchar) {
              assert.ok(
                Number(nextVarchar[1]) >= Number(prevVarchar[1]),
                `${loc}: TiDB Error 8200 — Avoid in-place VARCHAR shrink on '${tableName}.${colName}' (${prevVarchar[1]} -> ${nextVarchar[1]}); use a column swap`
              );
            }

            const prevEnum = extractEnumValues(prevDef);
            const nextEnum = extractEnumValues(nextDef);
            if (prevEnum && nextEnum) {
              const isAppendOnly =
                nextEnum.length >= prevEnum.length &&
                prevEnum.every((val, idx) => nextEnum[idx] === val);
              assert.ok(
                isAppendOnly,
                `${loc}: TiDB Error 8200 — In-place MODIFY COLUMN on ENUM '${tableName}.${colName}' must be append-only (use column swap to remove/reorder values)`
              );
            }
          }

          table.columns.set(colName, nextDef);
          continue;
        }

        assert.fail(`${loc}: Unrecognized ALTER TABLE clause on '${tableName}': ${clause}`);
      }
      continue;
    }

    assert.fail(`${loc}: Unrecognized SQL statement: ${stmt}`);
  }
}

function extractDecimalType(colDef: string): string | null {
  const match = colDef.match(/DECIMAL\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)/i);
  return match ? `DECIMAL(${match[1]},${match[2]})` : null;
}

test('classifyPrismaMigrateFailure fails fast on permanent Prisma & MySQL migration errors', () => {
  const permanentSamples: Array<[string, string]> = [
    [
      'Error: P3018\nA migration failed to apply.\nMigration name: 20261128110000_business_finance_complete\nDatabase error code: 1826\nDuplicate foreign key constraint name \'budgets_category_id_fkey\'',
      'P3018',
    ],
    [
      'Error: P3009\nmigrate found failed migrations in the target database, new migrations will not be applied.',
      'P3009',
    ],
    [
      'Database error code: 1826\nDuplicate foreign key constraint name \'budgets_category_id_fkey\'',
      'MYSQL_1826',
    ],
    ['ERROR 1060 (42S21): Duplicate column name \'entry_type\'', 'MYSQL_1060'],
    ['ERROR 1061 (42000): Duplicate key name \'bills_workspace_id_entry_type_idx\'', 'MYSQL_1061'],
    ['ERROR 1091 (42000): Can\'t DROP \'budgets_workspace_id_category_id_period_start_period_end_key\'', 'MYSQL_1091'],
    ['ERROR 1553 (HY000): Cannot drop index \'x\': needed in a foreign key constraint', 'MYSQL_1553'],
    ['ERROR 3750 (HY000): Unable to create or change a table without a primary key', 'MYSQL_3750'],
    ['ERROR 8200 (HY000): Unsupported multi schema change', 'TIDB_8200'],
    [
      'Error: not supported in CommonHandle\n   0: schema_core::state::ApplyMigrations',
      'TIDB_COMMON_HANDLE',
    ],
    ['ERROR 1054 (42S22): Unknown column \'contact_email\' in \'businesses\'', 'MYSQL_1054'],
    ['ERROR 1072 (42000): Key column \'entry_type\' doesn\'t exist in table', 'MYSQL_1072'],
    ['Error: P1000: Authentication failed against database server', 'P1000'],
  ];

  for (const [sample, expectedCode] of permanentSamples) {
    const res = classifyPrismaMigrateFailure(sample);
    assert.equal(res.retryable, false, `Expected non-retryable for ${expectedCode}`);
    assert.equal(res.category, 'permanent', `Expected permanent category for ${expectedCode}`);
    assert.equal(res.matchedCode, expectedCode);
  }

  // Permanent error must win even if transient text also appears in the log
  const mixed = classifyPrismaMigrateFailure(
    'P1001 transient warning followed by Error: P3018 Duplicate foreign key constraint name'
  );
  assert.equal(mixed.retryable, false);
  assert.equal(mixed.category, 'permanent');

  // Unknown failures must NOT be blindly retried
  const unknown = classifyPrismaMigrateFailure('Unexpected exit without known Prisma code');
  assert.equal(unknown.retryable, false);
  assert.equal(unknown.category, 'unknown');
});

test('GitHub Actions TiDB CI workflow runs real pinned TiDB + TiKV + PD (--store=tikv) to support Prisma CommonHandle _prisma_migrations scans', () => {
  const ciPath = path.resolve(process.cwd(), '.github/workflows/ci.yml');
  const ciYaml = fs.readFileSync(ciPath, 'utf8');

  // Extract tidb-migration-check job section
  const tidbSectionMatch = ciYaml.match(/  tidb-migration-check:[\s\S]*?(?=\n  [a-z0-9_-]+:|\s*$)/);
  assert.ok(tidbSectionMatch, 'Expected tidb-migration-check job in .github/workflows/ci.yml');
  const tidbJob = tidbSectionMatch[0];

  // Must use pinned real PD + TiKV + TiDB v8.5.4 images and --store=tikv (never mocktikv or :latest)
  assert.match(tidbJob, /PD_IMAGE:\s*pingcap\/pd:v8\.5\.4/);
  assert.match(tidbJob, /TIKV_IMAGE:\s*pingcap\/tikv:v8\.5\.4/);
  assert.match(tidbJob, /TIDB_IMAGE:\s*pingcap\/tidb:v8\.5\.4/);
  assert.match(tidbJob, /--store=tikv/);
  assert.doesNotMatch(tidbJob, /--store=mocktikv/);
  assert.doesNotMatch(tidbJob, /pingcap\/tidb:latest/);

  // Must pass --ulimit nofile=1048576:1048576 to TiKV docker run BEFORE the image name,
  // check runner nr_open limits, and verify effective soft/hard nofile limits inside TiKV
  const tikvRunMatch = tidbJob.match(/docker run -d[\s\S]*?--name "\$TIKV_CONTAINER"[\s\S]*?"\$TIKV_IMAGE"/);
  assert.ok(tikvRunMatch, 'Expected TiKV docker run invocation before "$TIKV_IMAGE"');
  assert.match(
    tikvRunMatch[0],
    /--ulimit nofile=1048576:1048576/,
    'Expected --ulimit nofile=1048576:1048576 to be passed before "$TIKV_IMAGE" in TiKV docker run'
  );
  assert.match(tidbJob, /\/proc\/sys\/fs\/nr_open/);
  assert.match(tidbJob, /Max open files/);
  assert.match(tidbJob, /TIKV_SOFT_NOFILE/);
  assert.match(tidbJob, /TIKV_HARD_NOFILE/);

  // Must NOT disable clustered indexes, bypass TiKV system checks, or suppress failures
  assert.doesNotMatch(tidbJob, /tidb_enable_clustered_index\s*=\s*(?:0|OFF)/i);
  assert.doesNotMatch(tidbJob, /skip-system-check/i);
  assert.doesNotMatch(tidbJob, /continue-on-error:\s*true/);

  // Must verify SELECT 1 readiness, inspect _prisma_migrations DDL & rows, run db:deploy twice, and check zero drift
  assert.match(tidbJob, /SELECT 1;/);
  assert.match(tidbJob, /SHOW CREATE TABLE _prisma_migrations/);
  assert.match(tidbJob, /FROM _prisma_migrations/);
  const deployMatches = tidbJob.match(/run:\s*npm run db:deploy/g) || [];
  assert.equal(deployMatches.length, 2, 'Expected exactly two npm run db:deploy runs for idempotency verification');
  assert.match(tidbJob, /prisma migrate status/);
  assert.match(tidbJob, /prisma migrate diff --from-url "\$DATABASE_URL" --to-schema-datamodel apps\/api\/prisma\/schema\.prisma --exit-code/);
});

test('classifyPrismaMigrateFailure retries genuine transient database connectivity errors', () => {
  const transientSamples: Array<[string, string]> = [
    ['Error: P1001: Can\'t reach database server at `gateway01.us-west-2.prod.aws.tidbcloud.com`:`4000`', 'P1001'],
    ['Error: P1002: The database server at `host`:`4000` was reached but timed out.', 'P1002'],
    ['Error: P1008: Operations timed out after 10000ms', 'P1008'],
    ['Error: P1017: Server has closed the connection.', 'P1017'],
    ['Error: P2024: Timed out fetching a new connection from the connection pool', 'P2024'],
    ['connect ECONNREFUSED 127.0.0.1:4000', 'NETWORK_ERROR'],
    ['read ETIMEDOUT', 'NETWORK_ERROR'],
    ['TiKV server timeout during cluster wake', 'NETWORK_ERROR'],
    ['region is unavailable', 'NETWORK_ERROR'],
  ];

  for (const [sample, expectedCode] of transientSamples) {
    const res = classifyPrismaMigrateFailure(sample);
    assert.equal(res.retryable, true, `Expected retryable for ${expectedCode}`);
    assert.equal(res.category, 'transient');
    assert.equal(res.matchedCode, expectedCode);
  }
});

test('All Prisma MySQL migrations execute cleanly under strict MySQL 8.4 + TiDB DDL rules with exact schema.prisma parity', () => {
  const migrationsRoot = path.resolve(process.cwd(), 'apps/api/prisma/migrations');
  const migrationDirs = fs
    .readdirSync(migrationsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  assert.ok(migrationDirs.length >= 6, 'Expected all 6 FinTrack Prisma migrations');

  // 1. Replay every migration.sql strictly in chronological order with TiDB DDL rules enforced
  const migratedState: SchemaState = {
    tables: new Map(),
    globalForeignKeys: new Map(),
  };

  for (const dir of migrationDirs) {
    const sqlPath = path.join(migrationsRoot, dir, 'migration.sql');
    assert.ok(fs.existsSync(sqlPath), `Missing migration.sql in ${dir}`);
    const sql = fs.readFileSync(sqlPath, 'utf8');
    applySqlToSchema(migratedState, sql, dir, { enforceTidbStrictDdl: true });
  }

  // 2. Generate the authoritative target DDL directly from apps/api/prisma/schema.prisma
  const prismaBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const diffResult = spawnSync(
    prismaBin,
    [
      'prisma',
      'migrate',
      'diff',
      '--from-empty',
      '--to-schema-datamodel',
      'apps/api/prisma/schema.prisma',
      '--script',
    ],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        DATABASE_URL: 'mysql://ci:ci@127.0.0.1:3306/fintrack_ci',
      },
    }
  );

  assert.equal(
    diffResult.status,
    0,
    `prisma migrate diff failed: ${diffResult.stderr || diffResult.stdout}`
  );

  const expectedState: SchemaState = {
    tables: new Map(),
    globalForeignKeys: new Map(),
  };
  applySqlToSchema(expectedState, diffResult.stdout, 'schema.prisma (expected)');

  // 3. Assert 100% parity on tables, primary keys, columns, DECIMAL precision, indexes, and foreign keys
  const migratedTables = Array.from(migratedState.tables.keys()).sort();
  const expectedTables = Array.from(expectedState.tables.keys()).sort();
  assert.deepEqual(migratedTables, expectedTables, 'Migrated tables must match schema.prisma exactly');

  for (const tableName of expectedTables) {
    const actualTable = migratedState.tables.get(tableName)!;
    const expectedTable = expectedState.tables.get(tableName)!;

    // Explicit primary key parity (Oracle MySQL HeatWave sql_require_primary_key = ON)
    assert.deepEqual(
      actualTable.primaryKey,
      expectedTable.primaryKey,
      `Primary key mismatch on table '${tableName}'`
    );

    // Exact column names & DECIMAL precision parity
    const actualCols = Array.from(actualTable.columns.keys()).sort();
    const expectedCols = Array.from(expectedTable.columns.keys()).sort();
    assert.deepEqual(actualCols, expectedCols, `Column set mismatch on table '${tableName}'`);

    for (const colName of expectedCols) {
      const expectedDecimal = extractDecimalType(expectedTable.columns.get(colName)!);
      const actualDecimal = extractDecimalType(actualTable.columns.get(colName)!);
      assert.equal(
        actualDecimal,
        expectedDecimal,
        `DECIMAL precision mismatch on '${tableName}.${colName}'`
      );
    }

    // Exact foreign keys parity (name, columns, refTable, refColumns, ON DELETE, ON UPDATE)
    const actualFkNames = Array.from(actualTable.foreignKeys.keys()).sort();
    const expectedFkNames = Array.from(expectedTable.foreignKeys.keys()).sort();
    assert.deepEqual(actualFkNames, expectedFkNames, `Foreign keys mismatch on table '${tableName}'`);

    for (const fkName of expectedFkNames) {
      assert.deepEqual(
        actualTable.foreignKeys.get(fkName),
        expectedTable.foreignKeys.get(fkName),
        `Foreign key definition mismatch for '${fkName}' on '${tableName}'`
      );
    }

    // Exact indexes parity (ignoring any implicit InnoDB index whose name equals a FK name when expected also doesn't define it explicitly)
    const filterExplicitIndexes = (t: TableState): Map<string, IndexDef> => {
      const explicit = new Map<string, IndexDef>();
      for (const [idxName, def] of t.indexes.entries()) {
        if (t.foreignKeys.has(idxName)) continue;
        explicit.set(idxName, def);
      }
      return explicit;
    };

    const actualExplicitIdx = filterExplicitIndexes(actualTable);
    const expectedExplicitIdx = filterExplicitIndexes(expectedTable);

    assert.deepEqual(
      Array.from(actualExplicitIdx.keys()).sort(),
      Array.from(expectedExplicitIdx.keys()).sort(),
      `Index names mismatch on table '${tableName}'`
    );

    for (const [idxName, expectedDef] of expectedExplicitIdx.entries()) {
      assert.deepEqual(
        actualExplicitIdx.get(idxName),
        expectedDef,
        `Index definition mismatch for '${idxName}' on '${tableName}'`
      );
    }
  }
});
