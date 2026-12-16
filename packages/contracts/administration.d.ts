export interface BranchStaffMember {
  id: string;
  name: string;
  email: string;
  active: boolean;
  roles: string[];
}

export interface BranchAuditEvent {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  actorId: string | null;
  actor: { name: string } | null;
}
