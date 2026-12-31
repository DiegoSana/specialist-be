import {
  Controller,
  Post,
  Get,
  Delete,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../identity/infrastructure/guards/jwt-auth.guard';
import { CurrentUser } from '../../shared/presentation/decorators/current-user.decorator';
import { UserEntity } from '../../identity/domain/entities/user.entity';
import { ClientService } from '../application/services/client.service';
import { UserProfileResponseDto } from '../application/dto/user-profile-response.dto';
import { ProfessionalSearchResultDto } from './dto/professional-response.dto';

@ApiTags('Clients')
@Controller('clients')
export class ClientsController {
  constructor(private readonly clientService: ClientService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create my client profile' })
  @ApiResponse({
    status: 201,
    description: 'Client profile created successfully',
    type: UserProfileResponseDto,
  })
  @ApiResponse({ status: 409, description: 'Client profile already exists' })
  async createClientProfile(
    @CurrentUser() user: UserEntity,
  ): Promise<UserProfileResponseDto> {
    const entity = await this.clientService.activateClientProfile(user.id);
    return UserProfileResponseDto.fromEntity(entity);
  }

  // Static segment: must be declared before any future `:professionalId`-like
  // route segment under /clients/me to avoid Nest route-order conflicts.
  @Get('me/saved-professionals')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List my saved (favorite) professionals' })
  @ApiResponse({
    status: 200,
    description: 'Saved professionals, hydrated',
    type: [ProfessionalSearchResultDto],
  })
  @ApiResponse({ status: 404, description: 'Client profile not found' })
  async listSavedProfessionals(
    @CurrentUser() user: UserEntity,
  ): Promise<ProfessionalSearchResultDto[]> {
    const professionals = await this.clientService.listSavedProfessionals(
      user.id,
    );
    return ProfessionalSearchResultDto.fromEntities(professionals);
  }

  @Post('me/saved-professionals/:professionalId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Save a professional as favorite' })
  @ApiResponse({ status: 200, description: 'Professional saved' })
  @ApiResponse({
    status: 404,
    description: 'Client profile or professional not found',
  })
  async saveProfessional(
    @CurrentUser() user: UserEntity,
    @Param('professionalId') professionalId: string,
  ): Promise<{ savedProfessionals: string[] }> {
    const client = await this.clientService.saveProfessional(
      user.id,
      professionalId,
    );
    return { savedProfessionals: client.savedProfessionals };
  }

  @Delete('me/saved-professionals/:professionalId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove a professional from favorites' })
  @ApiResponse({ status: 204, description: 'Professional removed' })
  @ApiResponse({ status: 404, description: 'Client profile not found' })
  async unsaveProfessional(
    @CurrentUser() user: UserEntity,
    @Param('professionalId') professionalId: string,
  ): Promise<void> {
    await this.clientService.unsaveProfessional(user.id, professionalId);
  }
}
