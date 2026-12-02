import { z } from "zod";
import { isValidDayText } from "@/lib/hours";

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

// One text per day: "08:00-20:00", "09:00-13:00, 15:00-18:00", "Closed" or "Open 24 hours".
const hoursText = z.string().trim().max(60).refine((v) => v === "" || isValidDayText(v), "Opening hours must look like 08:00-20:00 (closing time after opening time), Closed, or Open 24 hours.").optional();

export const providerFields = {
  name: z.string().trim().min(2).max(150),
  type: z.enum(["VETERINARY", "EMERGENCY_HOSPITAL", "GROOMING", "BOARDING", "TRAINING", "OTHER"]),
  address: z.string().trim().min(5).max(250),
  city: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(40).optional(),
  website: z.string().trim().url().max(200).optional(),
  services: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  hours: z.object(Object.fromEntries(DAYS.map((d) => [d, hoursText])) as Record<(typeof DAYS)[number], typeof hoursText>).default({}),
  closedOnPoya: z.boolean().default(false),
  closedOnPublicHolidays: z.boolean().default(false),
  isActive: z.boolean().default(true)
};

export const cleanHours = (hours: Record<string, string | undefined>) => Object.fromEntries(Object.entries(hours).filter(([, v]) => v));
