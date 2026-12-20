import type { Stay } from '@/rooms/utils/roomChoices.ts';
import type { GuestPick } from '@/guests/types/picker.ts';
import type { Outputs } from '~/lib/api.ts';

export interface Search {
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
}

export interface Choice {
  roomTypeId: string;
  ratePlanId: string;
}

/** The room type the desk opened, with the rate it chose there once it chose one. */
export type Opened = Pick<Choice, 'roomTypeId'> & Partial<Pick<Choice, 'ratePlanId'>>;

export type Availability = Outputs['availability']['search'];

export type Available = Availability['items'][number];

export type Offer = Available['offers'][number];

export interface BookableStay {
  propertyId: string;
  choice: Choice;
}

export type BookingStep = 'stay' | 'guest';

export interface SearchRowsProps {
  propertyId: string;
  search: Search;
  onSearch: (search: Search) => void;
}

interface GuestSelection {
  guest: GuestPick;
  onGuest: (pick: GuestPick) => void;
}

export interface BookingRowsProps extends GuestSelection {
  propertyId: string;
  roomTypeId: string;
  roomId?: string;
  /** The nights searched: the room picker offers rooms free on all of them. */
  stay: Stay;
}

export interface GuestStepProps extends GuestSelection {
  stay: BookableStay;
  search: Search;
  availability?: Availability;
  hidden: boolean;
  roomId?: string;
  companyId?: string;
}

export interface OfferPriceProps {
  price: NonNullable<Offer['price']>;
  currency: string;
}

export interface OfferChoiceProps {
  offer: Offer;
  currency: string;
}

export interface RoomTypeOffersProps {
  item: Available;
  currency: string;
  selectedRate?: string;
  onChoose: (choice: Choice) => void;
}

export interface OffersProps {
  availability: Availability;
  /** The open room type, which is the one booked. */
  roomTypeId?: string;
  choice: Choice | null;
  onOpen: (roomTypeId: string) => void;
  onChoose: (choice: Choice) => void;
}

export interface SelectedOfferProps {
  availability: Availability;
  choice: Choice;
  search: Search;
}
