import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import dataSource from './data-source';

const SEED_DIRECTORY = join(__dirname, 'seeds');

const getSeedFiles = async (): Promise<string[]> => {
  const files = await readdir(SEED_DIRECTORY);
  return files.filter((file) => file.endsWith('.sql')).sort();
};

const seed = async (): Promise<void> => {
  const files = await getSeedFiles();

  if (files.length === 0) {
    throw new Error('No SQL seed files found.');
  }

  await dataSource.initialize();
  const queryRunner = dataSource.createQueryRunner();

  try {
    await queryRunner.connect();
    await queryRunner.startTransaction();

    for (const file of files) {
      console.info(`----- Running seed: ${file} -----`);
      const sql = await readFile(join(SEED_DIRECTORY, file), 'utf8');
      await queryRunner.query(sql);
    }

    await queryRunner.commitTransaction();
    console.info(`Successfully executed ${files.length} seed file(s).`);
  } catch (error) {
    await queryRunner.rollbackTransaction();
    throw error;
  } finally {
    await queryRunner.release();
    await dataSource.destroy();
  }
};

seed().catch((error) => {
  console.error('Database seeding failed:', error);
  process.exitCode = 1;
});
