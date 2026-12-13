import 'dotenv/config';
import { join } from 'path';
import { DataSourceOptions } from 'typeorm';

export const buildDataSourceOptions = (): DataSourceOptions => ({
  type: 'postgres',

  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),

  database: process.env.DB_NAME,
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,

  entities: [join(__dirname, '/../**/*.entity{.ts,.js}')],
  migrations: [join(__dirname, '/migrations/*{.ts,.js}')],
  migrationsTableName: 'migrations',
  synchronize: false,

  logging:
    process.env.NODE_ENV === 'development'
      ? ['query', 'warn', 'error']
      : ['error'],

  extra: {
    max: Number(process.env.DB_POOL_MAX ?? 20),
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS ?? 5000),
  },
});
