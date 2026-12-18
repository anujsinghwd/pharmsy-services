import { SubscriptionPlan, SubscriptionStatus } from '@prisma/client';

export interface PharmacySubscriptionFields {
  subscriptionPlan: SubscriptionPlan;
  subscriptionStatus: SubscriptionStatus;
  subscriptionStartsAt: Date;
  subscriptionEndsAt: Date | null;
  subscriptionNotes: string | null;
}

export type EffectiveSubscriptionStatus =
  | 'TRIAL'
  | 'ACTIVE'
  | 'EXPIRING_SOON'
  | 'EXPIRED'
  | 'SUSPENDED';

export interface ComputedSubscriptionState {
  plan: SubscriptionPlan;
  storedStatus: SubscriptionStatus;
  effectiveStatus: EffectiveSubscriptionStatus;
  startsAt: string;
  endsAt: string | null;
  daysRemaining: number | null;
  isExpired: boolean;
  isExpiringSoon: boolean;
  notes: string | null;
  message: string | null;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function addOneMonth(from: Date): Date {
  const result = new Date(from.getTime());
  const targetMonth = result.getUTCMonth() + 1;
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(targetMonth);
  const daysInTargetMonth = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(day, daysInTargetMonth));
  return result;
}

function todayUtcDateOnly(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function toUtcDateOnly(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function formatReadableDate(date: Date): string {
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function computeSubscriptionState(
  pharmacy: PharmacySubscriptionFields,
): ComputedSubscriptionState {
  const today = todayUtcDateOnly();
  const endsAt = pharmacy.subscriptionEndsAt;
  const daysRemaining = endsAt
    ? Math.round((toUtcDateOnly(endsAt).getTime() - today.getTime()) / MS_PER_DAY)
    : null;

  let effectiveStatus: EffectiveSubscriptionStatus;
  if (pharmacy.subscriptionStatus === SubscriptionStatus.SUSPENDED) {
    effectiveStatus = 'SUSPENDED';
  } else if (
    pharmacy.subscriptionStatus === SubscriptionStatus.EXPIRED ||
    (daysRemaining !== null && daysRemaining < 0)
  ) {
    effectiveStatus = 'EXPIRED';
  } else if (daysRemaining !== null && daysRemaining <= 7) {
    effectiveStatus = 'EXPIRING_SOON';
  } else if (pharmacy.subscriptionStatus === SubscriptionStatus.TRIAL) {
    effectiveStatus = 'TRIAL';
  } else {
    effectiveStatus = 'ACTIVE';
  }

  const isExpired = effectiveStatus === 'EXPIRED' || effectiveStatus === 'SUSPENDED';
  const isExpiringSoon = effectiveStatus === 'EXPIRING_SOON';

  let message: string | null = null;
  if (effectiveStatus === 'SUSPENDED') {
    message =
      'Your pharmacy subscription has been suspended. Please contact the platform administrator to restore access.';
  } else if (effectiveStatus === 'EXPIRED') {
    message = endsAt
      ? `Your pharmacy subscription expired on ${formatReadableDate(endsAt)}. Please renew your subscription to continue using MedDesk.`
      : 'Your pharmacy subscription has expired. Please renew your subscription to continue using MedDesk.';
  } else if (isExpiringSoon && endsAt) {
    message =
      daysRemaining === 0
        ? `Your ${pharmacy.subscriptionPlan} subscription is expiring today (${formatReadableDate(endsAt)}). Please renew to avoid interruption.`
        : `Your ${pharmacy.subscriptionPlan} subscription is expiring soon (${daysRemaining} day(s) left, ends ${formatReadableDate(endsAt)}).`;
  } else if (effectiveStatus === 'TRIAL' && endsAt && daysRemaining !== null) {
    message = `Your subscription is on a 1-month trial and will expire on ${formatReadableDate(endsAt)} (${daysRemaining} day(s) left).`;
  }

  return {
    plan: pharmacy.subscriptionPlan,
    storedStatus: pharmacy.subscriptionStatus,
    effectiveStatus,
    startsAt: pharmacy.subscriptionStartsAt.toISOString(),
    endsAt: endsAt ? endsAt.toISOString() : null,
    daysRemaining,
    isExpired,
    isExpiringSoon,
    notes: pharmacy.subscriptionNotes,
    message,
  };
}
