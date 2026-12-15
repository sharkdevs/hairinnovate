export interface OfflineNoticeView {
  id: string;
  template: string;
  channel: string;
  status: string;
  attempts: number;
  reasonCode: string | null;
  createdAt: string;
  nextAttemptAt: string | null;
  recordedAt: string | null;
}
