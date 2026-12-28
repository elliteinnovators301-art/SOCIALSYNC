import { z } from "zod";
import { NGO_INVITABLE_ROLES } from "../constants/enums";
import { isValidObjectIdString } from "../utils/tenantQuery";

const objectIdSchema = z
  .string()
  .refine(isValidObjectIdString, "Must be a valid ObjectId");

export const ngoMembershipParamsSchema = z.object({
  ngoId: objectIdSchema,
  membershipId: objectIdSchema,
});

export const ngoInvitationParamsSchema = z.object({
  ngoId: objectIdSchema,
  invitationId: objectIdSchema,
});

export const updateMemberRoleSchema = z
  .object({
    newRole: z.enum(NGO_INVITABLE_ROLES),
    expectedVersion: z.number().int().min(1),
  })
  .strict();

export const memberActionReasonSchema = z
  .object({
    reason: z.string().trim().min(2).max(500).optional(),
    expectedVersion: z.number().int().min(1),
  })
  .strict();

export const transferOwnershipSchema = z
  .object({
    targetMemberUserId: objectIdSchema,
  })
  .strict();

export const createInvitationSchema = z
  .object({
    email: z.string().trim().email().max(254),
    role: z.enum(NGO_INVITABLE_ROLES),
  })
  .strict();

export const revokeInvitationSchema = z
  .object({
    reason: z.string().trim().min(2).max(500).optional(),
  })
  .strict();

export const acceptInvitationSchema = z
  .object({
    token: z.string().trim().min(16).max(512),
  })
  .strict();

export type UpdateMemberRoleDto = z.infer<typeof updateMemberRoleSchema>;
export type MemberActionReasonDto = z.infer<typeof memberActionReasonSchema>;
export type TransferOwnershipDto = z.infer<typeof transferOwnershipSchema>;
export type CreateInvitationDto = z.infer<typeof createInvitationSchema>;
export type RevokeInvitationDto = z.infer<typeof revokeInvitationSchema>;
export type AcceptInvitationDto = z.infer<typeof acceptInvitationSchema>;
