import type { QueryClient } from '@tanstack/react-query';
import { getAuthSessionBinding } from '@/services/apiClient';

// One navigation only. Never persist a success message in proposal history.
const receipts = new WeakMap<QueryClient,string>();

function receiptKey(trainer:string, relationship:string, proposal:string) {
  const {authEpoch, capabilityEpoch} = getAuthSessionBinding();
  return JSON.stringify([authEpoch,capabilityEpoch,trainer,relationship,proposal]);
}

export function markProposalSent(client:QueryClient, trainer:string, relationship:string, proposal:string) {
  receipts.set(client, receiptKey(trainer,relationship,proposal));
}

export function takeProposalReceipt(client:QueryClient, trainer:string, relationship:string, proposal:string) {
  if (receipts.get(client)!==receiptKey(trainer,relationship,proposal)) return false;
  receipts.delete(client);
  return true;
}
