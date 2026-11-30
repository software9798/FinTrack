import React from 'react';
import { HelpSupportView } from '../components/system/HelpSupportView';
import { NotificationsView } from '../components/system/NotificationsView';
import { PersonalSettingsView } from '../components/system/PersonalSettingsView';
import { SecurityAuditView } from '../components/system/SecurityAuditView';

export function NotificationsPage() {
  return <NotificationsView />;
}

export function SecurityAuditPage() {
  return <SecurityAuditView />;
}

export function SettingsPage() {
  return <PersonalSettingsView />;
}

export function HelpSupportPage() {
  return <HelpSupportView />;
}
