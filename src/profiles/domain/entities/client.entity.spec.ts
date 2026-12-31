import { ClientEntity } from './client.entity';

describe('ClientEntity', () => {
  const makeClient = (savedProfessionals: string[] = []): ClientEntity =>
    new ClientEntity(
      'client-1',
      'user-1',
      null,
      savedProfessionals,
      null,
      null,
      new Date('2026-01-01'),
      new Date('2026-01-01'),
    );

  describe('hasSavedProfessional', () => {
    it('returns true when the professional is saved', () => {
      const client = makeClient(['prof-1']);
      expect(client.hasSavedProfessional('prof-1')).toBe(true);
    });

    it('returns false when the professional is not saved', () => {
      const client = makeClient(['prof-1']);
      expect(client.hasSavedProfessional('prof-2')).toBe(false);
    });
  });

  describe('withSavedProfessional', () => {
    it('adds the professional id and returns a new instance', () => {
      const client = makeClient([]);
      const updated = client.withSavedProfessional('prof-1');

      expect(updated).not.toBe(client);
      expect(updated.savedProfessionals).toEqual(['prof-1']);
      // original instance is untouched (immutability)
      expect(client.savedProfessionals).toEqual([]);
    });

    it('is idempotent when the professional is already saved', () => {
      const client = makeClient(['prof-1']);
      const updated = client.withSavedProfessional('prof-1');

      expect(updated).toBe(client);
      expect(updated.savedProfessionals).toEqual(['prof-1']);
    });

    it('appends to an existing list without duplicating entries', () => {
      const client = makeClient(['prof-1']);
      const updated = client.withSavedProfessional('prof-2');

      expect(updated.savedProfessionals).toEqual(['prof-1', 'prof-2']);
    });
  });

  describe('withoutSavedProfessional', () => {
    it('removes the professional id and returns a new instance', () => {
      const client = makeClient(['prof-1', 'prof-2']);
      const updated = client.withoutSavedProfessional('prof-1');

      expect(updated).not.toBe(client);
      expect(updated.savedProfessionals).toEqual(['prof-2']);
      // original instance is untouched (immutability)
      expect(client.savedProfessionals).toEqual(['prof-1', 'prof-2']);
    });

    it('is idempotent when the professional is not saved', () => {
      const client = makeClient(['prof-1']);
      const updated = client.withoutSavedProfessional('prof-2');

      expect(updated).toBe(client);
      expect(updated.savedProfessionals).toEqual(['prof-1']);
    });
  });
});
