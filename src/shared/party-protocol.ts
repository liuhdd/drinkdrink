import type { ExternalValue } from './types.ts';
import { arrayInput, integerInput, invalid, required, textInput, uuidInput } from './validation.ts';

export const PARTY_LIMIT = 8;
export const PARTY_TTL = 24 * 60 * 60 * 1000;
export const PARTY_MESSAGE_LIMIT = 12_000;
export const PARTY_MAILBOX_LIMIT = 128;
export type PartySeat = { id: string; name: string };
export type PartyRoom = { id: string; expiresAt: number; closed: boolean; seats: PartySeat[] };
export type PartyIdentity = { roomId: string; seatId: string; token: string };
export type SignalKind = 'offer' | 'answer' | 'fallback' | 'fallback-ready' | 'relay' | 'leave';
export type PartySignal = { seq: number; id: string; from: string; to: string; attempt: string; kind: SignalKind; payload: string };

export function partyCode(value: ExternalValue): string {
  const code = typeof value === 'string' ? value.replaceAll('-', '').trim().toUpperCase() : '';
  if (!/^[A-HJ-NP-Z2-9]{12}$/.test(code)) invalid('code', '12 位房间码', null);
  return code;
}
export function partyToken(value: ExternalValue): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) invalid('token', '有效随机凭证', null);
  return value;
}
export function partyName(value: ExternalValue): string {
  const name = textInput(value, 'name', 24).trim();
  if (!name || /[\u0000-\u001f\u007f]/.test(name)) invalid('name','1–24 字昵称', null);
  return name;
}
export function partySeatId(value: ExternalValue): string { return value === 'host' ? value : uuidInput(value, 'seatId'); }
export function partyKind(value: ExternalValue): SignalKind {
  if (value !== 'offer' && value !== 'answer' && value !== 'fallback' && value !== 'fallback-ready' && value !== 'relay' && value !== 'leave') invalid('kind','信令类型',null);
  return value;
}
export function partyPayload(value: ExternalValue): string {
  if (typeof value !== 'string' || new TextEncoder().encode(value).length > PARTY_MESSAGE_LIMIT) invalid('payload', '有限长度字符串', null);
  return value;
}
export function parsePartyRoom(value: ExternalValue): PartyRoom {
  const closed = required(value,'closed','room');
  if (typeof closed !== 'boolean') invalid('closed','布尔值',null);
  const seats = arrayInput(required(value,'seats','room'),'seats').map(seat=>({
    id:partySeatId(required(seat,'id','seat')),name:partyName(required(seat,'name','seat'))
  }));
  if (!seats.length || seats.length > PARTY_LIMIT || seats[0]?.id !== 'host' || new Set(seats.map(s=>s.id)).size!==seats.length) invalid('seats','有效座位',null);
  return { id:uuidInput(required(value,'id','room'),'room id'), expiresAt:integerInput(required(value,'expiresAt','room'),'expiresAt',1,Number.MAX_SAFE_INTEGER), closed, seats };
}
export function parsePartySignal(value: ExternalValue): PartySignal {
  return {seq:integerInput(required(value,'seq','signal'),'seq',1,Number.MAX_SAFE_INTEGER),
    id:uuidInput(required(value,'id','signal'),'id'),from:partySeatId(required(value,'from','signal')),to:partySeatId(required(value,'to','signal')),
    attempt:uuidInput(required(value,'attempt','signal'),'attempt'),kind:partyKind(required(value,'kind','signal')),payload:partyPayload(required(value,'payload','signal'))};
}
