import { disconnectDatabase, getPrismaClient } from '../src/config/database';
import { auditWorkspaceConsistency } from '../src/services/reconciliationService';

/**
 * Strictly READ-ONLY reconciliation audit script for FinTrack TiDB/MySQL databases.
 * Inspects account openingBalance + ledger transactions + internal transfers vs stored currentBalance,
 * and checks confirmed ReceiptDocuments for missing or mismatched transaction links.
 *
 * NEVER modifies, repairs, or deletes any database records.
 *
 * Usage:
 *   npm run db:reconcile
 *   npm run db:reconcile -- --workspace-id=1
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const wsArg = args.find((arg) => arg.startsWith('--workspace-id='));
  const specificWorkspaceId = wsArg ? wsArg.split('=')[1]?.trim() : undefined;

  if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.startsWith('mysql://')) {
    console.error(
      '[FinTrack:Reconcile] DATABASE_URL is not configured with a mysql:// connection string. Aborting read-only audit.'
    );
    process.exitCode = 1;
    return;
  }

  const prisma = getPrismaClient();
  let workspaceIds: bigint[] = [];

  if (specificWorkspaceId) {
    if (!/^[1-9]\d{0,19}$/.test(specificWorkspaceId)) {
      console.error('[FinTrack:Reconcile] Invalid --workspace-id value. Expected positive integer.');
      process.exitCode = 1;
      return;
    }
    workspaceIds = [BigInt(specificWorkspaceId)];
  } else {
    const workspaces = await prisma.workspace.findMany({
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    workspaceIds = workspaces.map((w) => w.id);
  }

  const reports = [];
  for (const id of workspaceIds) {
    reports.push(await auditWorkspaceConsistency(id));
  }

  const inconsistentCount = reports.filter((r) => !r.isConsistent).length;
  const totalDryRunRepairActions = reports.reduce(
    (sum, r) => sum + r.dryRunRepairPlan.length,
    0
  );

  console.log(
    JSON.stringify(
      {
        readOnly: true,
        auditedAt: new Date().toISOString(),
        workspacesAudited: reports.length,
        consistentWorkspaces: reports.length - inconsistentCount,
        inconsistentWorkspaces: inconsistentCount,
        totalDryRunRepairActions,
        reports,
      },
      null,
      2
    )
  );

  if (inconsistentCount > 0) {
    process.exitCode = 2;
  }
}

main()
  .catch((err) => {
    console.error(
      '[FinTrack:Reconcile] Audit failed:',
      err instanceof Error ? err.message : 'Unknown error'
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDatabase().catch(() => undefined);
  });
