import { z } from "zod";
import {
  ATTENDANCE_STATUSES,
  OPPORTUNITY_STATUSES,
  REGISTRATION_STATUSES,
  VOLUNTEER_REGISTRATION_MODES,
} from "../constants/enums";
import { paginationQuerySchema } from "../utils/pagination";
import { isValidObjectIdString } from "../utils/tenantQuery";

const objectIdSchema = z
  .string()
  .refine(isValidObjectIdString, "Must be a valid ObjectId");

const hhmmRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

const availabilityWindowSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startTime: z.string().regex(hhmmRegex, "startTime must be HH:mm"),
    endTime: z.string().regex(hhmmRegex, "endTime must be HH:mm"),
  })
  .strict()
  .refine(
    (w) => {
      const [sh, sm] = w.startTime.split(":").map(Number);
      const [eh, em] = w.endTime.split(":").map(Number);
      return eh * 60 + em > sh * 60 + sm;
    },
    { message: "endTime must be later than startTime" }
  );

export const upsertVolunteerProfileSchema = z
  .object({
    skills: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
    interests: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
    availability: z.array(availabilityWindowSchema).max(21).default([]),
    preferredLocation: z
      .object({
        city: z.string().trim().min(2).max(80),
        state: z.string().trim().min(2).max(80),
        country: z.string().trim().min(2).max(80),
        remoteAvailable: z.boolean().default(false),
      })
      .strict(),
    experienceYears: z.number().int().min(0).max(60).default(0),
    experienceSummary: z.string().trim().max(1000).optional(),
    isPublicDirectoryVisible: z.boolean().default(false),
  })
  .strict();

export const opportunityIdParamSchema = z.object({
  opportunityId: objectIdSchema,
});

export const ngoOpportunityParamsSchema = z.object({
  ngoId: objectIdSchema,
  opportunityId: objectIdSchema,
});

export const opportunityShiftParamsSchema = z.object({
  opportunityId: objectIdSchema,
  shiftId: objectIdSchema,
});

export const registrationIdParamSchema = z.object({
  registrationId: objectIdSchema,
});

export const ngoRegistrationParamsSchema = z.object({
  ngoId: objectIdSchema,
  registrationId: objectIdSchema,
});

export const createOpportunitySchema = z
  .object({
    campaignId: objectIdSchema.optional(),
    title: z.string().trim().min(5).max(160),
    description: z.string().trim().min(10).max(4000),
    requiredSkills: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
    location: z
      .object({
        city: z.string().trim().min(2).max(80),
        state: z.string().trim().min(2).max(80),
        country: z.string().trim().min(2).max(80),
        venue: z.string().trim().max(200).optional(),
        isRemote: z.boolean().default(false),
      })
      .strict(),
    requiredVolunteers: z.number().int().positive().max(100_000),
    status: z.enum(OPPORTUNITY_STATUSES).default("OPEN"),
    registrationMode: z
      .enum(VOLUNTEER_REGISTRATION_MODES)
      .default("INSTANT_CONFIRMATION"),
  })
  .strict();

export const updateOpportunitySchema = z
  .object({
    title: z.string().trim().min(5).max(160).optional(),
    description: z.string().trim().min(10).max(4000).optional(),
    requiredSkills: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
    requiredVolunteers: z.number().int().positive().max(100_000).optional(),
    status: z.enum(OPPORTUNITY_STATUSES).optional(),
    registrationMode: z.enum(VOLUNTEER_REGISTRATION_MODES).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one updatable field must be provided",
  });

export const createShiftSchema = z
  .object({
    title: z.string().trim().min(3).max(120),
    startTime: z.coerce.date(),
    endTime: z.coerce.date(),
    location: z.string().trim().min(2).max(200),
    maxCapacity: z.number().int().positive().max(100_000),
  })
  .strict()
  .refine((d) => d.endTime > d.startTime, {
    message: "endTime must be later than startTime",
    path: ["endTime"],
  });

export const registerShiftSchema = z
  .object({})
  .strict()
  .optional();

export const withdrawRegistrationSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .optional();

export const updateRegistrationStatusSchema = z
  .object({
    status: z.enum([
      "APPROVED",
      "REJECTED",
      "CANCELLED",
      "COMPLETED",
      "NO_SHOW",
    ]),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const recordAttendanceSchema = z
  .object({
    status: z.enum(ATTENDANCE_STATUSES),
    checkInTime: z.coerce.date().optional(),
    checkOutTime: z.coerce.date().optional(),
    hoursLogged: z.number().min(0).max(24).default(0),
    notes: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine(
    (d) => !d.checkInTime || !d.checkOutTime || d.checkOutTime >= d.checkInTime,
    {
      message: "checkOutTime must be >= checkInTime",
      path: ["checkOutTime"],
    }
  );

export const listOpportunitiesQuerySchema = paginationQuerySchema.extend({
  city: z.string().trim().max(80).optional(),
  skill: z.string().trim().max(60).optional(),
  status: z.enum(OPPORTUNITY_STATUSES).optional(),
});

export const listRegistrationsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(REGISTRATION_STATUSES).optional(),
  shiftId: objectIdSchema.optional(),
});

export type UpsertVolunteerProfileDto = z.infer<
  typeof upsertVolunteerProfileSchema
>;
export type CreateOpportunityDto = z.infer<typeof createOpportunitySchema>;
export type UpdateOpportunityDto = z.infer<typeof updateOpportunitySchema>;
export type CreateShiftDto = z.infer<typeof createShiftSchema>;
export type UpdateRegistrationStatusDto = z.infer<
  typeof updateRegistrationStatusSchema
>;
export type RecordAttendanceDto = z.infer<typeof recordAttendanceSchema>;
