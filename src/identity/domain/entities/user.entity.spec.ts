import { UserStatus } from '@prisma/client';
import { createMockUser } from '../../../__mocks__/test-utils';

describe('UserEntity', () => {
  describe('isBlocked', () => {
    it('is true for SUSPENDED', () => {
      const user = createMockUser({ status: UserStatus.SUSPENDED });
      expect(user.isBlocked()).toBe(true);
    });

    it('is true for BANNED', () => {
      const user = createMockUser({ status: UserStatus.BANNED });
      expect(user.isBlocked()).toBe(true);
    });

    it('is false for ACTIVE', () => {
      const user = createMockUser({ status: UserStatus.ACTIVE });
      expect(user.isBlocked()).toBe(false);
    });

    it('is false for PENDING (pending verification is not a block)', () => {
      const user = createMockUser({ status: UserStatus.PENDING });
      expect(user.isBlocked()).toBe(false);
    });
  });

  describe('canCreateProfessionalProfile', () => {
    it('denies a pure client (client profile, no provider profile yet)', () => {
      const user = createMockUser({
        status: UserStatus.ACTIVE,
        hasClientProfile: true,
        hasProfessionalProfile: false,
        hasCompanyProfile: false,
      });

      expect(user.canCreateProfessionalProfile()).toBe(false);
    });

    it('allows a user with no profiles at all (professional-track signup)', () => {
      const user = createMockUser({
        status: UserStatus.ACTIVE,
        hasClientProfile: false,
        hasProfessionalProfile: false,
        hasCompanyProfile: false,
      });

      expect(user.canCreateProfessionalProfile()).toBe(true);
    });

    it('allows a client who already has a company profile', () => {
      const user = createMockUser({
        status: UserStatus.ACTIVE,
        hasClientProfile: true,
        hasProfessionalProfile: false,
        hasCompanyProfile: true,
      });

      expect(user.canCreateProfessionalProfile()).toBe(true);
    });

    it('denies an inactive user even without a client profile', () => {
      const user = createMockUser({
        status: UserStatus.SUSPENDED,
        hasClientProfile: false,
        hasProfessionalProfile: false,
        hasCompanyProfile: false,
      });
      jest.spyOn(user, 'isActive').mockReturnValue(false);

      expect(user.canCreateProfessionalProfile()).toBe(false);
    });
  });

  describe('canCreateCompanyProfile', () => {
    it('denies a pure client (client profile, no provider profile yet)', () => {
      const user = createMockUser({
        status: UserStatus.ACTIVE,
        hasClientProfile: true,
        hasProfessionalProfile: false,
        hasCompanyProfile: false,
      });

      expect(user.canCreateCompanyProfile()).toBe(false);
    });

    it('allows a user with no profiles at all', () => {
      const user = createMockUser({
        status: UserStatus.ACTIVE,
        hasClientProfile: false,
        hasProfessionalProfile: false,
        hasCompanyProfile: false,
      });

      expect(user.canCreateCompanyProfile()).toBe(true);
    });

    it('allows a client who already has a professional profile', () => {
      const user = createMockUser({
        status: UserStatus.ACTIVE,
        hasClientProfile: true,
        hasProfessionalProfile: true,
        hasCompanyProfile: false,
      });

      expect(user.canCreateCompanyProfile()).toBe(true);
    });

    it('denies an inactive user even without a client profile', () => {
      const user = createMockUser({
        status: UserStatus.SUSPENDED,
        hasClientProfile: false,
        hasProfessionalProfile: false,
        hasCompanyProfile: false,
      });
      jest.spyOn(user, 'isActive').mockReturnValue(false);

      expect(user.canCreateCompanyProfile()).toBe(false);
    });
  });
});
