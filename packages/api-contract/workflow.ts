import type { Balance, PaymentAttempt, PaymentRequest, Settlement } from "./types";

export type PaymentAudit = { id: string; action: string; created_at: string; actor_user_id: string };
export type Reversal = { id: string; reason: string; status: string; requested_by: string; requested_at: string; decided_by?: string; decided_at?: string };
export type WorkflowSettlement = Settlement & { payment_request_id?: string; verification_method?: string; completed_at?: string; reversal?: Reversal; reversal_history?: Reversal[] };
export type WorkflowAttemptCreated = PaymentAttempt & { expires_at: string; created_at: string };
export type WorkflowAttempt = WorkflowAttemptCreated & { effective_status: string; failure_reason?: string; settlement?: WorkflowSettlement | null; audit_history?: PaymentAudit[] };
export type WorkflowRequestSummary = PaymentRequest & { request_reference: string; outstanding_paise: number };
export type WorkflowRequest = WorkflowRequestSummary & { settlements: WorkflowSettlement[]; attempts: WorkflowAttempt[]; payer_position: Balance; audit_history: PaymentAudit[] };
export type SettlementDetail = WorkflowSettlement & { attempt: PaymentAttempt | null; payment_request: WorkflowRequestSummary | null; payer_position: Balance; recipient_position: Balance; audit_history: PaymentAudit[] };
export type PaymentHistory = (WorkflowSettlement | WorkflowAttempt) & { kind: "settlement" | "attempt"; effective_status: string };

export const paymentStatus = (status: string) => ({ initiated: "Awaiting payment / UTR", submitted: "Awaiting recipient confirmation", pending: "Awaiting recipient confirmation", completed: "Confirmed by recipient", failed: "Failure reported by sender", cancelled: "Cancelled", rejected: "Receipt rejected", reversed: "Reversed by both members", expired: "Expired", requested: "Requested", accepted: "Accepted", partially_paid: "Partially paid" }[status] || status);
