import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { folios } from '#/db/schema/folios.ts';
import { housekeepingTasks, maintenanceOrders } from '#/db/schema/operations.ts';
import { properties, rooms, roomTypes } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { serviceOrders } from '#/db/schema/services.ts';

export const amount = (minor: number, currency: string) => {
  const format = new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
  });

  return format.format(minor / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 0));
};

export const hashed = (key: string) => createHash('sha256').update(key).digest('hex');

export const day = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

export const reservationFacts = async (tx: Tx, id: string) => {
  const [row] = await tx
    .select({
      id: reservations.id,
      number: reservations.number,
      checkIn: reservations.checkIn,
      checkOut: reservations.checkOut,
      total: reservations.totalAmount,
      currency: reservations.currency,
      channel: reservations.channel,
      createdBy: reservations.createdBy,
      customerId: reservations.customerId,
      property: properties.name,
      roomType: roomTypes.name,
    })
    .from(reservations)
    .innerJoin(properties, eq(properties.id, reservations.propertyId))
    .innerJoin(roomTypes, eq(roomTypes.id, reservations.roomTypeId))
    .where(eq(reservations.id, id));

  return row;
};

export type ReservationFacts = NonNullable<Awaited<ReturnType<typeof reservationFacts>>>;

export const stayLine = (reservation: ReservationFacts) =>
  `${reservation.property} · ${reservation.roomType} · ${day(reservation.checkIn)} to ${day(reservation.checkOut)}`;

export const folioFacts = async (tx: Tx, id: string) => {
  const [row] = await tx
    .select({ id: folios.id, number: folios.number, reservationId: folios.reservationId })
    .from(folios)
    .where(eq(folios.id, id));

  return row;
};

export const roomFacts = async (tx: Tx, id: string) => {
  const [row] = await tx
    .select({ id: rooms.id, number: rooms.number, property: properties.name })
    .from(rooms)
    .innerJoin(properties, eq(properties.id, rooms.propertyId))
    .where(eq(rooms.id, id));

  return row;
};

export const taskFacts = async (tx: Tx, id: string) => {
  const [row] = await tx
    .select({
      id: housekeepingTasks.id,
      type: housekeepingTasks.type,
      createdBy: housekeepingTasks.createdBy,
      room: rooms.number,
    })
    .from(housekeepingTasks)
    .innerJoin(rooms, eq(rooms.id, housekeepingTasks.roomId))
    .where(eq(housekeepingTasks.id, id));

  return row;
};

export const orderFacts = async (tx: Tx, id: string) => {
  const [row] = await tx
    .select({
      id: maintenanceOrders.id,
      number: maintenanceOrders.number,
      description: maintenanceOrders.description,
      createdBy: maintenanceOrders.createdBy,
      roomId: maintenanceOrders.roomId,
      property: properties.name,
    })
    .from(maintenanceOrders)
    .innerJoin(properties, eq(properties.id, maintenanceOrders.propertyId))
    .where(eq(maintenanceOrders.id, id));

  if (!row) return undefined;

  const room = row.roomId ? await roomFacts(tx, row.roomId) : undefined;

  return { ...row, place: room ? `room ${room.number}` : row.property };
};

export const serviceOrderFacts = async (tx: Tx, id: string) => {
  const [row] = await tx
    .select({
      id: serviceOrders.id,
      name: serviceOrders.name,
      quantity: serviceOrders.quantity,
      wantedAt: serviceOrders.wantedAt,
      note: serviceOrders.note,
      number: reservations.number,
      room: rooms.number,
      property: properties.name,
      timezone: properties.timezone,
    })
    .from(serviceOrders)
    .innerJoin(properties, eq(properties.id, serviceOrders.propertyId))
    .innerJoin(reservations, eq(reservations.id, serviceOrders.reservationId))
    .leftJoin(rooms, eq(rooms.id, reservations.roomId))
    .where(eq(serviceOrders.id, id));

  return row;
};

/** A moment as the hotel's clock shows it: `20 Nov, 10:00`. */
export const hotelTime = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(at);
