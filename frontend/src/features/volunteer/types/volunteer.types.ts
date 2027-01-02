import type {
  PaginatedResult,
  VolunteerRegistrationMode,
} from "@/types/public.types";
export type { VolunteerRegistrationMode };

export type OpportunityStatus = "DRAFT" | "OPEN" | "CLOSED" | "CANCELLED";
export type ShiftStatus = "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type RegistrationStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "CANCELLED"
  | "WITHDRAWN"
  | "COMPLETED"
  | "NO_SHOW";
export type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED";

export interface AvailabilityWindow {
  dayOfWeek: number; // 0 (Sunday) - 6 (Saturday)
  startTime: string; // HH:mm
  endTime: string; // HH:mm
}

export interface VolunteerPreferredLocation {
  city: string;
  state: string;
  country: string;
  remoteAvailable: boolean;
}

export interface VolunteerProfileDto {
  _id?: string;
  id?: string;
  userId: string;
  skills: string[];
  interests: string[];
  availability: AvailabilityWindow[];
  preferredLocation: VolunteerPreferredLocation;
  experienceYears: number;
  experienceSummary?: string;
  isProfileComplete: boolean;
  isPublicDirectoryVisible: boolean;
  totalVerifiedHours: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface UpsertVolunteerProfilePayload {
  skills: string[];
  interests: string[];
  availability: AvailabilityWindow[];
  preferredLocation: VolunteerPreferredLocation;
  experienceYears: number;
  experienceSummary?: string;
  isPublicDirectoryVisible: boolean;
}

export interface OpportunityLocationDto {
  city: string;
  state: string;
  country: string;
  venue?: string;
  isRemote: boolean;
}

export interface VolunteerOpportunityDto {
  _id: string;
  ngoProfileId: string;
  campaignId?: string;
  title: string;
  description: string;
  requiredSkills: string[];
  location: OpportunityLocationDto;
  requiredVolunteers: number;
  status: OpportunityStatus;
  registrationMode?: VolunteerRegistrationMode;
  createdAt?: string;
  updatedAt?: string;
}

export interface VolunteerShiftDto {
  _id: string;
  opportunityId: string;
  ngoProfileId: string;
  title: string;
  startTime: string;
  endTime: string;
  location: string;
  maxCapacity: number;
  confirmedCount: number;
  status: ShiftStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface VolunteerRegistrationDto {
  _id: string;
  volunteerUserId: string;
  opportunityId: string;
  shiftId: string;
  ngoProfileId: string;
  applicationDate: string;
  status: RegistrationStatus;
  approvedBy?: string;
  approvedAt?: string;
  cancelReason?: string;
  cancelledAt?: string;
  opportunityTitle?: string;
  shiftTitle?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface VolunteerAttendanceDto {
  _id: string;
  registrationId: string;
  shiftId: string;
  volunteerUserId: string;
  ngoProfileId: string;
  checkInTime?: string;
  checkOutTime?: string;
  hoursLogged: number;
  status: AttendanceStatus;
  verifiedBy: string;
  verifiedAt: string;
  notes?: string;
  shiftTitle?: string;
  opportunityTitle?: string;
}

export type VolunteerOpportunitiesPage = PaginatedResult<VolunteerOpportunityDto>;
export type VolunteerRegistrationsPage = PaginatedResult<VolunteerRegistrationDto>;
export type VolunteerAttendancePage = PaginatedResult<VolunteerAttendanceDto>;

export interface ListOpportunitiesParams {
  page?: number;
  limit?: number;
  city?: string;
  skill?: string;
  sortBy?: "createdAt" | "title";
  sortOrder?: "asc" | "desc";
}

export interface OpportunityDetailResult {
  opportunity: VolunteerOpportunityDto;
  shifts: VolunteerShiftDto[];
}

export interface VolunteerMatchResult {
  score: number; // 0-100 explainable rule-based score
  matchedSkills: string[];
  missingSkills: string[];
  locationMatched: boolean;
  reasons: string[];
}
