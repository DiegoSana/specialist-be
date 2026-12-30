import { UserStatus, AuthProvider } from '@prisma/client';

/**
 * Authorization context for user operations.
 */
export interface UserAuthContext {
  userId: string;
  isAdmin: boolean;
}

export class UserEntity {
  static createLocal(params: {
    id: string;
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    phone?: string | null;
    status?: UserStatus;
    phoneVerified?: boolean;
    emailVerified?: boolean;
    now?: Date;
  }): UserEntity {
    const now = params.now ?? new Date();
    return new UserEntity(
      params.id,
      params.email,
      params.password,
      params.firstName,
      params.lastName,
      params.phone ?? null,
      null,
      false,
      params.status ?? UserStatus.PENDING,
      now,
      now,
      false,
      false,
      false,
      null,
      null,
      AuthProvider.LOCAL,
      params.phoneVerified ?? false,
      params.emailVerified ?? false,
    );
  }

  static createOAuth(params: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    profilePictureUrl: string | null;
    provider: Exclude<AuthProvider, 'LOCAL'>;
    externalId: string;
    status?: UserStatus;
    phoneVerified?: boolean;
    emailVerified?: boolean;
    now?: Date;
  }): UserEntity {
    const now = params.now ?? new Date();
    // OAuth providers (Google/Facebook) are assumed to have verified email
    const emailVerified = params.emailVerified ?? true;
    return new UserEntity(
      params.id,
      params.email,
      null,
      params.firstName,
      params.lastName,
      null,
      params.profilePictureUrl,
      false,
      params.status ?? UserStatus.ACTIVE,
      now,
      now,
      false,
      false,
      false,
      params.provider === AuthProvider.GOOGLE ? params.externalId : null,
      params.provider === AuthProvider.FACEBOOK ? params.externalId : null,
      params.provider,
      params.phoneVerified ?? false,
      emailVerified,
    );
  }

  constructor(
    public readonly id: string,
    public readonly email: string,
    public readonly password: string | null,
    public readonly firstName: string,
    public readonly lastName: string,
    public readonly phone: string | null,
    public readonly profilePictureUrl: string | null,
    public readonly isAdmin: boolean,
    public readonly status: UserStatus,
    public readonly createdAt: Date,
    public readonly updatedAt: Date,
    public readonly hasClientProfile: boolean = false,
    public readonly hasProfessionalProfile: boolean = false,
    public readonly hasCompanyProfile: boolean = false,
    public readonly googleId: string | null = null,
    public readonly facebookId: string | null = null,
    public readonly authProvider: AuthProvider = AuthProvider.LOCAL,
    public readonly phoneVerified: boolean = false,
    public readonly emailVerified: boolean = false,
    public readonly whatsappOptedOut: boolean = false,
    public readonly whatsappOptedOutAt: Date | null = null,
    // Aggregate rating as a client (PROVIDER_TO_CLIENT reviews) — see ReviewService.updateClientRating.
    public readonly clientAverageRating: number = 0,
    public readonly clientTotalReviews: number = 0,
  ) {}

  getFullName(): string {
    return `${this.firstName} ${this.lastName}`;
  }

  isActive(): boolean {
    return this.status === UserStatus.ACTIVE;
  }

  /**
   * An admin-suspended or admin-banned account. This is a more fundamental gate than "active
   * profile" (ProfileActivationService): it blocks the account at the identity/authentication
   * layer, before any profile-activation math is even consulted. PENDING is intentionally not
   * blocked — a user can log in and act while pending (self-)verification.
   */
  isBlocked(): boolean {
    return (
      this.status === UserStatus.SUSPENDED || this.status === UserStatus.BANNED
    );
  }

  isClient(): boolean {
    return this.hasClientProfile;
  }

  isProfessional(): boolean {
    return this.hasProfessionalProfile;
  }

  isCompany(): boolean {
    return this.hasCompanyProfile;
  }

  /**
   * Check if user is any type of service provider
   */
  isServiceProvider(): boolean {
    return this.hasProfessionalProfile || this.hasCompanyProfile;
  }

  isAdminUser(): boolean {
    return this.isAdmin;
  }

  /**
   * A "pure client" (hasClientProfile && no provider profile yet) cannot create a
   * Professional profile in the MVP. A user who already has a Company profile can
   * always add a Professional profile too, even if they also have a client profile.
   */
  canCreateProfessionalProfile(): boolean {
    return (
      this.isActive() && (!this.hasClientProfile || this.hasCompanyProfile)
    );
  }

  /**
   * Same rule as `canCreateProfessionalProfile`, mirrored for Company: an existing
   * Professional profile is what unlocks Company creation for a client.
   */
  canCreateCompanyProfile(): boolean {
    return (
      this.isActive() && (!this.hasClientProfile || this.hasProfessionalProfile)
    );
  }

  canCreateRequest(): boolean {
    return this.hasClientProfile && this.isActive();
  }

  /**
   * User has verified both email and phone (required for "active profile" in MVP).
   * Admin can override via manual confirmation (separate flow).
   */
  isFullyVerified(): boolean {
    return this.emailVerified && this.phoneVerified;
  }

  hasBothProfiles(): boolean {
    return this.hasClientProfile && this.hasProfessionalProfile;
  }

  hasAnyProviderProfile(): boolean {
    return this.hasProfessionalProfile || this.hasCompanyProfile;
  }

  withUpdatedProfile(input: {
    firstName?: string;
    lastName?: string;
    phone?: string | null;
    email?: string;
    profilePictureUrl?: string | null;
    now?: Date;
  }): UserEntity {
    const now = input.now ?? new Date();

    // Determine new phone value
    const newPhone = input.phone !== undefined ? input.phone : this.phone;

    // Determine new email value (if provided)
    const newEmail = input.email !== undefined ? input.email : this.email;

    // Invalidate phone verification if phone changed
    const phoneChanged = input.phone !== undefined && newPhone !== this.phone;
    const phoneVerified = phoneChanged ? false : this.phoneVerified;

    // Invalidate email verification if email changed
    const emailChanged = input.email !== undefined && newEmail !== this.email;
    const emailVerified = emailChanged ? false : this.emailVerified;

    return new UserEntity(
      this.id,
      newEmail,
      this.password,
      input.firstName !== undefined ? input.firstName : this.firstName,
      input.lastName !== undefined ? input.lastName : this.lastName,
      newPhone,
      input.profilePictureUrl !== undefined
        ? input.profilePictureUrl
        : this.profilePictureUrl,
      this.isAdmin,
      this.status,
      this.createdAt,
      now,
      this.hasClientProfile,
      this.hasProfessionalProfile,
      this.hasCompanyProfile,
      this.googleId,
      this.facebookId,
      this.authProvider,
      phoneVerified,
      emailVerified,
      this.whatsappOptedOut,
      this.whatsappOptedOutAt,
      this.clientAverageRating,
      this.clientTotalReviews,
    );
  }

  withStatus(status: UserStatus, now: Date = new Date()): UserEntity {
    return new UserEntity(
      this.id,
      this.email,
      this.password,
      this.firstName,
      this.lastName,
      this.phone,
      this.profilePictureUrl,
      this.isAdmin,
      status,
      this.createdAt,
      now,
      this.hasClientProfile,
      this.hasProfessionalProfile,
      this.hasCompanyProfile,
      this.googleId,
      this.facebookId,
      this.authProvider,
      this.phoneVerified,
      this.emailVerified,
      this.whatsappOptedOut,
      this.whatsappOptedOutAt,
      this.clientAverageRating,
      this.clientTotalReviews,
    );
  }

  /**
   * Link Google account to this user.
   * Sets emailVerified to true since Google has verified the email.
   */
  linkGoogle(
    googleId: string,
    profilePictureUrl?: string | null,
    now: Date = new Date(),
  ): UserEntity {
    return new UserEntity(
      this.id,
      this.email,
      this.password,
      this.firstName,
      this.lastName,
      this.phone,
      this.profilePictureUrl || profilePictureUrl || null,
      this.isAdmin,
      this.status,
      this.createdAt,
      now,
      this.hasClientProfile,
      this.hasProfessionalProfile,
      this.hasCompanyProfile,
      googleId,
      this.facebookId,
      this.authProvider,
      this.phoneVerified,
      true, // Google has verified this email
      this.whatsappOptedOut,
      this.whatsappOptedOutAt,
      this.clientAverageRating,
      this.clientTotalReviews,
    );
  }

  /**
   * Link Facebook account to this user.
   * Sets emailVerified to true since Facebook has verified the email.
   */
  linkFacebook(
    facebookId: string,
    profilePictureUrl?: string | null,
    now: Date = new Date(),
  ): UserEntity {
    return new UserEntity(
      this.id,
      this.email,
      this.password,
      this.firstName,
      this.lastName,
      this.phone,
      this.profilePictureUrl || profilePictureUrl || null,
      this.isAdmin,
      this.status,
      this.createdAt,
      now,
      this.hasClientProfile,
      this.hasProfessionalProfile,
      this.hasCompanyProfile,
      this.googleId,
      facebookId,
      this.authProvider,
      this.phoneVerified,
      true, // Facebook has verified this email
      this.whatsappOptedOut,
      this.whatsappOptedOutAt,
      this.clientAverageRating,
      this.clientTotalReviews,
    );
  }

  // ─────────────────────────────────────────────────────────────
  // Authorization Methods
  // ─────────────────────────────────────────────────────────────

  /**
   * Check if this user is the same as the one in the context.
   */
  isSelf(ctx: UserAuthContext): boolean {
    return this.id === ctx.userId;
  }

  /**
   * Check if user can view this user's full profile.
   * - Self can always view own profile
   * - Admin can view any user's profile
   */
  canBeViewedBy(ctx: UserAuthContext): boolean {
    if (ctx.isAdmin) return true;
    return this.isSelf(ctx);
  }

  /**
   * Check if user can edit this user's profile (name, phone, picture).
   * - Self can edit own profile
   * - Admin can edit any user's profile
   */
  canBeEditedBy(ctx: UserAuthContext): boolean {
    if (ctx.isAdmin) return true;
    return this.isSelf(ctx);
  }

  /**
   * Check if user can change this user's status (ACTIVE, SUSPENDED, etc).
   * - Only admins can change user status
   * - Users cannot change their own status
   */
  canChangeStatusBy(ctx: UserAuthContext): boolean {
    return ctx.isAdmin;
  }

  /**
   * Check if user can delete/deactivate this account.
   * - Self can delete own account
   * - Admin can delete any account
   */
  canBeDeletedBy(ctx: UserAuthContext): boolean {
    if (ctx.isAdmin) return true;
    return this.isSelf(ctx);
  }

  // ─────────────────────────────────────────────────────────────
  // Helper: Build AuthContext
  // ─────────────────────────────────────────────────────────────

  /**
   * Mark phone as verified.
   */
  withPhoneVerified(now: Date = new Date()): UserEntity {
    return new UserEntity(
      this.id,
      this.email,
      this.password,
      this.firstName,
      this.lastName,
      this.phone,
      this.profilePictureUrl,
      this.isAdmin,
      this.status,
      this.createdAt,
      now,
      this.hasClientProfile,
      this.hasProfessionalProfile,
      this.hasCompanyProfile,
      this.googleId,
      this.facebookId,
      this.authProvider,
      true,
      this.emailVerified,
      this.whatsappOptedOut,
      this.whatsappOptedOutAt,
      this.clientAverageRating,
      this.clientTotalReviews,
    );
  }

  /**
   * Mark email as verified.
   */
  withEmailVerified(now: Date = new Date()): UserEntity {
    return new UserEntity(
      this.id,
      this.email,
      this.password,
      this.firstName,
      this.lastName,
      this.phone,
      this.profilePictureUrl,
      this.isAdmin,
      this.status,
      this.createdAt,
      now,
      this.hasClientProfile,
      this.hasProfessionalProfile,
      this.hasCompanyProfile,
      this.googleId,
      this.facebookId,
      this.authProvider,
      this.phoneVerified,
      true,
      this.whatsappOptedOut,
      this.whatsappOptedOutAt,
      this.clientAverageRating,
      this.clientTotalReviews,
    );
  }

  /**
   * Admin override: set email and/or phone verification flags (manual confirmation).
   */
  withVerificationOverrides(overrides: {
    emailVerified?: boolean;
    phoneVerified?: boolean;
  }): UserEntity {
    const phoneVerified =
      overrides.phoneVerified !== undefined
        ? overrides.phoneVerified
        : this.phoneVerified;
    const emailVerified =
      overrides.emailVerified !== undefined
        ? overrides.emailVerified
        : this.emailVerified;
    return new UserEntity(
      this.id,
      this.email,
      this.password,
      this.firstName,
      this.lastName,
      this.phone,
      this.profilePictureUrl,
      this.isAdmin,
      this.status,
      this.createdAt,
      this.updatedAt,
      this.hasClientProfile,
      this.hasProfessionalProfile,
      this.hasCompanyProfile,
      this.googleId,
      this.facebookId,
      this.authProvider,
      phoneVerified,
      emailVerified,
      this.whatsappOptedOut,
      this.whatsappOptedOutAt,
      this.clientAverageRating,
      this.clientTotalReviews,
    );
  }

  /**
   * Set the WhatsApp opt-out flag. WhatsApp is the mandatory communication channel for
   * operating on the platform (see ProfileActivationService), so opting out blocks future
   * activity without touching requests already in flight.
   */
  withWhatsAppOptedOut(optedOut: boolean, now: Date = new Date()): UserEntity {
    return new UserEntity(
      this.id,
      this.email,
      this.password,
      this.firstName,
      this.lastName,
      this.phone,
      this.profilePictureUrl,
      this.isAdmin,
      this.status,
      this.createdAt,
      this.updatedAt,
      this.hasClientProfile,
      this.hasProfessionalProfile,
      this.hasCompanyProfile,
      this.googleId,
      this.facebookId,
      this.authProvider,
      this.phoneVerified,
      this.emailVerified,
      optedOut,
      optedOut ? now : null,
      this.clientAverageRating,
      this.clientTotalReviews,
    );
  }

  /**
   * Set a new hashed password (local password reset / change). Does not touch
   * phone/email verification, status or any other flag.
   */
  withPassword(hashedPassword: string, now: Date = new Date()): UserEntity {
    return new UserEntity(
      this.id,
      this.email,
      hashedPassword,
      this.firstName,
      this.lastName,
      this.phone,
      this.profilePictureUrl,
      this.isAdmin,
      this.status,
      this.createdAt,
      now,
      this.hasClientProfile,
      this.hasProfessionalProfile,
      this.hasCompanyProfile,
      this.googleId,
      this.facebookId,
      this.authProvider,
      this.phoneVerified,
      this.emailVerified,
      this.whatsappOptedOut,
      this.whatsappOptedOutAt,
      this.clientAverageRating,
      this.clientTotalReviews,
    );
  }

  static buildAuthContext(userId: string, isAdmin: boolean): UserAuthContext {
    return { userId, isAdmin };
  }
}
