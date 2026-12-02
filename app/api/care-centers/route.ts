import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { colomboNow, openStatus, parseIsoDate } from "@/lib/hours";

export const runtime = "nodejs";
const RADIUS_KM = 25;

const select = { id: true, name: true, type: true, address: true, city: true, countryCode: true, phone: true, website: true, services: true, openingHours: true, closedOnPoya: true, closedOnPublicHolidays: true, latitude: true, longitude: true, dataUpdatedAt: true } as const;

function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * GET /api/care-centers?q=Colombo        city, area or postcode (matched against city and address)
 * GET /api/care-centers?lat=6.9&lng=79.8  nearest first (q is optional and narrows the results)
 * `city` is still accepted as an alias of `q`.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? url.searchParams.get("city"))?.trim().slice(0, 100);
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  const hasPoint = url.searchParams.has("lat") && url.searchParams.has("lng") && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && Number.isFinite(lat) && Number.isFinite(lng);
  if (!hasPoint && (!q || q.length < 2)) return NextResponse.json({ error: "Enter a city, area or postcode to search." }, { status: 400 });

  const providers = await prisma.provider.findMany({
    where: {
      isActive: true,
      verifiedAt: { not: null },
      ...(q && q.length >= 2 ? { OR: [{ city: { contains: q, mode: "insensitive" as const } }, { address: { contains: q, mode: "insensitive" as const } }] } : {}),
      ...(hasPoint && !q ? { latitude: { not: null }, longitude: { not: null } } : {})
    },
    select,
    orderBy: { name: "asc" },
    take: hasPoint ? 500 : 40
  });

  // Holidays and closures for today are loaded once for the whole request (not once per center).
  const today = parseIsoDate(colomboNow(new Date()).isoDate)!;
  const [holidays, closures] = await Promise.all([
    prisma.holiday.findMany({ where: { date: today }, select: { kind: true, name: true } }),
    prisma.providerClosure.findMany({ where: { providerId: { in: providers.map((p) => p.id) }, startDate: { lte: today }, OR: [{ endDate: null }, { endDate: { gte: today } }] }, select: { providerId: true, reason: true, customHours: true } })
  ]);
  const data = providers.map(({ closedOnPoya, closedOnPublicHolidays, ...p }) => ({
    ...p,
    latitude: p.latitude == null ? null : Number(p.latitude),
    longitude: p.longitude == null ? null : Number(p.longitude),
    openNow: openStatus(p.openingHours, new Date(), { closedOnPoya, closedOnPublicHolidays, holidays, closures: closures.filter((c) => c.providerId === p.id) }),
    distanceKm: hasPoint && p.latitude != null && p.longitude != null ? Math.round(distanceKm(lat, lng, Number(p.latitude), Number(p.longitude)) * 10) / 10 : null
  }));
  if (hasPoint) data.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  // A location search only lists clinics that are actually near the person, not the whole island.
  const nearby = hasPoint && !q ? data.filter((p) => p.distanceKm != null && p.distanceKm <= RADIUS_KM) : data;
  return NextResponse.json({ data: nearby.slice(0, 40), radiusKm: hasPoint && !q ? RADIUS_KM : null, checkedAt: new Date().toISOString() });
}
