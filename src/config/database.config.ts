import { ConfigService } from '@nestjs/config';
import { DataSourceOptions } from 'typeorm';

export const getDatabaseConfig = (
  configService: ConfigService,
): DataSourceOptions => {
  const entitiesPath = [__dirname + '/../**/*.entity{.ts,.js}'];
  const migrationsPath = [__dirname + '/../migrations/*{.ts,.js}'];
  return {
    type: 'postgres' as const,
    host: configService.getOrThrow<string>('DB_HOST'),
    port: configService.getOrThrow<number>('DB_PORT'),
    database: configService.getOrThrow<string>('DB_NAME'),
    username: configService.getOrThrow<string>('DB_USERNAME'),
    password: configService.getOrThrow<string>('DB_PASSWORD'),
    entities: entitiesPath,
    migrations: migrationsPath,
    migrationsTableName: 'migrations',
    synchronize: false,
    logging:
      configService.get('NODE_ENV') === 'development'
        ? ['error', 'warn']
        : ['error'],
    extra: {
      max: configService.get<number>('DB_POOL_MAX', 20),
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      statement_timeout: configService.get<number>(
        'DB_STATEMENT_TIMEOUT_MS',
        5000,
      ),
    },
  };
};
