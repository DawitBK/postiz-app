import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ModerateInboxDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(400)
  id: string;

  @IsIn(['hide', 'delete', 'block'])
  action: 'hide' | 'delete' | 'block';
}
