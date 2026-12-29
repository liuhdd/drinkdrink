import { integer, sqliteTable, text, index, uniqueIndex } from 'drizzle-orm/sqlite-core';

// 保留已部署的迁移和表，匿名设备使用独立表。 Retain the previously deployed migration and table; anonymous devices use a separate table.
export const ledgers = sqliteTable('ledgers', {
  userId: text('user_id').primaryKey(),
  data: text('data').notNull(),
  revision: integer('revision').notNull().default(1),
});

export const deviceLedgers = sqliteTable('device_ledgers', {
  deviceId: text('device_id').primaryKey(),
  data: text('data').notNull(),
  revision: integer('revision').notNull().default(1),
  generation: text('generation').notNull(),
  updatedAt: integer('updated_at').notNull(),
  cleanupAt: integer('cleanup_at').notNull(),
  lastRequestId: text('last_request_id'),
  lastRequestHash: text('last_request_hash'),
}, table => [index('device_ledgers_updated_at_idx').on(table.updatedAt), index('device_ledgers_cleanup_at_idx').on(table.cleanupAt)]);

export const deviceCharades = sqliteTable('device_charades', {
  deviceId: text('device_id').primaryKey(),
  questionOrder: text('question_order').notNull(),
  drawn: integer('drawn').notNull(),
  round: integer('round').notNull(),
  revision: integer('revision').notNull(),
  generation: text('generation').notNull(),
  lastRequestId: text('last_request_id'),
  lastRequestHash: text('last_request_hash'),
});

export const guandanRooms = sqliteTable('guandan_rooms', {
  roomId: text('room_id').primaryKey(),
  data: text('data').notNull(),
  version: integer('version').notNull(),
  expiresAt: integer('expires_at').notNull(),
}, table => [index('guandan_rooms_expires_at_idx').on(table.expiresAt)]);

// 临时匿名联机信令与中转队列，不接触账本。 / Ephemeral anonymous signaling and relay, separate from ledger.
export const partyRooms = sqliteTable('party_rooms', {
  roomId: text('room_id').primaryKey(),
  inviteHash: text('invite_hash').notNull().unique(),
  data: text('data').notNull(),
  version: integer('version').notNull(),
  expiresAt: integer('expires_at').notNull(),
}, table => [index('party_rooms_expires_at_idx').on(table.expiresAt)]);
export const partyMessages = sqliteTable('party_messages', {
  seq: integer('seq').primaryKey({ autoIncrement: true }),
  roomId: text('room_id').notNull().references(() => partyRooms.roomId, { onDelete: 'cascade' }),
  senderId: text('sender_id').notNull(),
  recipientId: text('recipient_id').notNull(),
  messageId: text('message_id').notNull(),
  attempt: text('attempt').notNull(),
  kind: text('kind').notNull(),
  payload: text('payload').notNull(),
  createdAt: integer('created_at').notNull(),
}, table => [
  index('party_messages_recipient_idx').on(table.roomId, table.recipientId, table.seq),
  index('party_messages_created_idx').on(table.createdAt),
  uniqueIndex('party_messages_identity_idx').on(table.roomId, table.senderId, table.messageId),
]);
