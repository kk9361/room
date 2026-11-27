export type User = {
  id: string;
  username: string;
  display_name: string;
  email?: string;
  platform_role: string;
  must_change_password: boolean;
  avatar_data?: string | null;
};
export type Member = {
  user_id: string;
  role: "room_admin" | "room_member";
  status: string;
  display_name?: string;
  username?: string;
  avatar_data?: string | null;
};
export type Room = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  currency: string;
  status: string;
  members: Member[];
  settings: { allow_member_expenses: boolean };
};
export type Category = { id: string; name: string; is_active: boolean };
export type Expense = {
  id: string;
  expense_date: string;
  description: string;
  category_id?: string;
  total_paise: number;
  amount_paise?: number;
  paid_by: string;
  created_by: string;
  status: string;
  split_type: string;
  splits: { user_id: string; share_paise: number }[];
  notes?: string;
  payment_method?: string;
  created_at?: string;
  reversed_at?: string;
  reversal_reason?: string;
  paid_by_name?: string;
  category_name?: string;
  settlement_tracking?: string;
  member_shares?: { user_id: string; display_name: string; share_paise: number }[];
  audit_history?: { id: string; action: string; created_at: string }[];
};
export type Balance = {
  user_id: string;
  paid_paise: number;
  share_paise: number;
  net_paise: number;
  settlements_paid_paise: number;
  settlements_received_paise: number;
};
export type Transfer = {
  from_user_id: string;
  to_user_id: string;
  amount_paise: number;
};
export type PaymentRequest = {
  id: string;
  room_id: string;
  requester_id: string;
  payer_id: string;
  amount_paise: number;
  paid_paise: number;
  pending_paise: number;
  remaining_paise: number;
  message: string;
  status: "requested" | "accepted" | "partially_paid" | "completed" | "rejected" | "cancelled" | "expired";
  expires_at: string;
  created_at: string;
};
export type Settlement = Transfer & {
  id: string;
  status: string;
  payment_method: string;
  note: string;
  created_at: string;
  utr?: string;
  reference?: string;
  payment_attempt_id?: string;
};
export type PaymentAttempt = Transfer & {
  id: string; reference: string; upi_uri: string;
  receiver_upi_id: string; receiver_name: string;
  status: string; payment_request_id?: string;
};
export type PaymentProfile = { upi_id: string; account_name: string; verification_status: string };
export type AppNotification = { id: string; room_id: string; event: string; resource_type?: string; message: string; read: boolean; created_at: string; resource_id: string };
export type ActivityEvent = { id: string; resource_id: string; action: string; target: string; created_at: string };
export type Announcement = {
  id: string;
  title: string;
  body: string;
  created_at: string;
  status: string;
};
export type Page<T> = {
  items: T[];
  page: number;
  page_size: number;
  total: number;
};
export type Report = {
  total_paise: number;
  count: number;
  by_category: { category_id: string; amount_paise: number }[];
  by_month: { month: string; amount_paise: number }[];
  by_payer: { user_id: string; amount_paise: number }[];
  member_totals?: Balance[];
};
export type AnalyticsReport = {
  scope: string; period: string; from: string; to: string;
  previous_from: string; previous_to: string;
  total_paise: number; previous_total_paise: number; count: number;
  shared_paise: number; personal_paise: number;
  by_category: { category_id: string; name: string; amount_paise: number; previous_paise: number }[];
  timeline: { date: string; amount_paise: number; shared_paise: number; personal_paise: number; settled_paise: number }[];
  member_totals: Balance[];
  settlements: { completed_paise: number; pending_paise: number; count: number };
  current_position: { payable_paise: number; receivable_paise: number };
};
export type StatementTransaction = Expense & Settlement & {
  kind: "expense" | "payment"; member_share_paise?: number;
};
export type MemberStatementData = {
  balance: Balance; owes: Transfer[]; owed_to: Transfer[];
  expenses: Page<Expense>; settlements: Settlement[];
  summary: { payable_paise: number; receivable_paise: number; completed_paise: number; pending_paise: number };
  transactions: Page<StatementTransaction>;
  payment_requests: PaymentRequest[];
};
