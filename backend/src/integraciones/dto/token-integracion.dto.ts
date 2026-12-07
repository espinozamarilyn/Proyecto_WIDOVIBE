import { IsString, MaxLength, MinLength } from 'class-validator';

export class TokenIntegracionDto {
  @IsString() @MinLength(8) @MaxLength(64)
  clientId!: string;

  @IsString() @MinLength(32) @MaxLength(128)
  clientSecret!: string;
}
