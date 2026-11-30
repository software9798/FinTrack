import React from 'react';
import { DocumentVaultWorkspace } from '../components/documents/DocumentVaultWorkspace';

export function PersonalDocumentsPage() {
  return <DocumentVaultWorkspace scope="personal" />;
}

export function BusinessDocumentsPage() {
  return <DocumentVaultWorkspace scope="business" />;
}
