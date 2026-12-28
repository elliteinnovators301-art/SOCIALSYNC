import User from "./User";
import NGOProfile from "./NGOProfile";
import Campaign from "./Campaign";
import CampaignUpdate from "./CampaignUpdate";
import CampaignExpense from "./CampaignExpense";
import ImpactReport from "./ImpactReport";
import Donation from "./Donation";
import VolunteerProfile from "./VolunteerProfile";
import VolunteerOpportunity from "./VolunteerOpportunity";
import VolunteerShift from "./VolunteerShift";
import VolunteerRegistration from "./VolunteerRegistration";
import Attendance from "./Attendance";
import NGORequirement from "./NGORequirement";
import Contribution from "./Contribution";
import ResourceListing from "./ResourceListing";
import ResourceRequest from "./ResourceRequest";
import ResourceTransfer from "./ResourceTransfer";
import RequirementFulfillment from "./RequirementFulfillment";
import Notification from "./Notification";
import ConsentRecord from "./ConsentRecord";
import AuditLog from "./AuditLog";
import NGOMembership from "./NGOMembership";
import NGOInvitation from "./NGOInvitation";

export {
  User,
  NGOProfile,
  Campaign,
  CampaignUpdate,
  CampaignExpense,
  ImpactReport,
  Donation,
  VolunteerProfile,
  VolunteerOpportunity,
  VolunteerShift,
  VolunteerRegistration,
  Attendance,
  NGORequirement,
  Contribution,
  ResourceListing,
  ResourceRequest,
  ResourceTransfer,
  RequirementFulfillment,
  Notification,
  ConsentRecord,
  AuditLog,
  NGOMembership,
  NGOInvitation,
};

/**
 * Ordered registry of all 23 approved SOCIALSYNC Mongoose models.
 * Used as the single source of truth by initializeDatabase.ts and tests.
 */
export const ALL_MODELS = [
  User,
  NGOProfile,
  Campaign,
  CampaignUpdate,
  CampaignExpense,
  ImpactReport,
  Donation,
  VolunteerProfile,
  VolunteerOpportunity,
  VolunteerShift,
  VolunteerRegistration,
  Attendance,
  NGORequirement,
  Contribution,
  ResourceListing,
  ResourceRequest,
  ResourceTransfer,
  RequirementFulfillment,
  Notification,
  ConsentRecord,
  AuditLog,
  NGOMembership,
  NGOInvitation,
] as const;
