import { ConfigService } from '@nestjs/config';
import { DataSourceOptions } from 'typeorm';
import { buildDataSourceOptions } from './typeorm-options';

export const getDatabaseConfig = (
  _configService: ConfigService,
): DataSourceOptions => {
  return buildDataSourceOptions();
};
