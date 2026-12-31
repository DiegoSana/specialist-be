import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { UpdateUserDto } from '../dto/update-user.dto';
// Cross-context dependency - using Service instead of Repository (DDD)
import { UserService } from '../../../identity/application/services/user.service';
import { UserEntity } from '../../../identity/domain/entities/user.entity';
import {
  ClientRepository,
  CLIENT_REPOSITORY,
} from '../../domain/repositories/client.repository';
import { ClientEntity } from '../../domain/entities/client.entity';
import { randomUUID } from 'crypto';
// Same-module dependency (ProfilesModule) - plain injection, no forwardRef needed
import { ProfessionalService } from './professional.service';
import { ProfessionalEntity } from '../../domain/entities/professional.entity';

@Injectable()
export class ClientService {
  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(CLIENT_REPOSITORY)
    private readonly clientRepository: ClientRepository,
    private readonly professionalService: ProfessionalService,
  ) {}

  private async getClientByUserIdOrFail(userId: string): Promise<ClientEntity> {
    const client = await this.clientRepository.findByUserId(userId);
    if (!client) {
      throw new NotFoundException('Client profile not found');
    }
    return client;
  }

  async getProfile(userId: string): Promise<UserEntity> {
    // Include profiles so flags are correctly derived
    return this.userService.findByIdOrFail(userId, true);
  }

  async updateProfile(
    userId: string,
    updateDto: UpdateUserDto,
  ): Promise<UserEntity> {
    // Validate profilePictureUrl if provided
    if (
      updateDto.profilePictureUrl !== undefined &&
      updateDto.profilePictureUrl !== null &&
      updateDto.profilePictureUrl !== ''
    ) {
      try {
        new URL(updateDto.profilePictureUrl);
      } catch {
        throw new BadRequestException('profilePictureUrl must be a valid URL');
      }
    }

    return this.userService.update(userId, updateDto);
  }

  async activateClientProfile(userId: string): Promise<UserEntity> {
    // Check if user exists
    const user = await this.userService.findByIdOrFail(userId, true);

    // Check if client profile already exists
    if (user.hasClientProfile) {
      throw new ConflictException('Client profile already exists');
    }

    // Create client profile (aggregate completo)
    await this.clientRepository.save(
      ClientEntity.createForUser({
        id: randomUUID(),
        userId,
      }),
    );

    // Return updated user with client profile
    return this.userService.findByIdOrFail(userId, true);
  }

  async saveProfessional(
    userId: string,
    professionalId: string,
  ): Promise<ClientEntity> {
    const client = await this.getClientByUserIdOrFail(userId);

    // Validate the professional exists before saving it as a favorite
    // (findById throws NotFoundException otherwise)
    await this.professionalService.findById(professionalId);

    const updated = client.withSavedProfessional(professionalId);
    return this.clientRepository.save(updated);
  }

  async unsaveProfessional(
    userId: string,
    professionalId: string,
  ): Promise<ClientEntity> {
    const client = await this.getClientByUserIdOrFail(userId);
    const updated = client.withoutSavedProfessional(professionalId);
    return this.clientRepository.save(updated);
  }

  async listSavedProfessionals(userId: string): Promise<ProfessionalEntity[]> {
    const client = await this.getClientByUserIdOrFail(userId);

    const professionals = await Promise.all(
      client.savedProfessionals.map(async (professionalId) => {
        try {
          return await this.professionalService.findById(professionalId);
        } catch (error) {
          if (error instanceof NotFoundException) {
            // Professional may have been removed since it was saved as a favorite
            return null;
          }
          throw error;
        }
      }),
    );

    return professionals.filter(
      (professional): professional is ProfessionalEntity =>
        professional !== null,
    );
  }
}
