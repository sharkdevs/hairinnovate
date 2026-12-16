import {
  BellRing,
  Boxes,
  ChartColumn,
  ClipboardCheck,
  ClipboardPlus,
  FileSearch,
  FolderTree,
  Handshake,
  History,
  Inbox,
  LayoutDashboard,
  ListChecks,
  Plus,
  ReceiptText,
  Scissors,
  Store,
  Tag,
  Truck,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { IconKey } from "./destinations";

const icons: Record<IconKey, LucideIcon> = {
  dashboard: LayoutDashboard,
  catalogue: Tag,
  inventory: Boxes,
  procurement: Truck,
  pos: Store,
  orders: ReceiptText,
  services: Scissors,
  work: ClipboardCheck,
  customers: Users,
  trade: Handshake,
  inbox: Inbox,
  reports: ChartColumn,
  team: UserCog,
  audit: History,
  add: Plus,
  intake: ClipboardPlus,
  categories: FolderTree,
  research: FileSearch,
  payments: Wallet,
  notices: BellRing,
  types: ListChecks,
};

/** A decorative line icon; the adjacent text always carries the name. */
export function DeskIcon({
  name,
  size = 16,
}: {
  name: IconKey;
  size?: number;
}) {
  const Icon = icons[name];
  return (
    <Icon aria-hidden="true" focusable="false" size={size} strokeWidth={1.75} />
  );
}
