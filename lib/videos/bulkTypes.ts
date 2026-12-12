// Shapes passed between the bulk block / unblock dialog and its server actions (no server code here).

export type BulkMember = { id: string; broker: string; email: string; accountId: string | null; label: string; blocked: boolean };
export type BrokerClient = { clientId: number; email: string; name: string | null; lastTradeAt: string | null; lastDepositAt: string | null };
export type CsLeadData = { lastActivityAt: string | null; kyc: string | null; bank: string | null; deposit: string | null; trade: string | null };
