import functions from '@google-cloud/functions-framework';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { createHandler } from './src/handler.js';

initializeApp();
const db = getFirestore();

const handler = createHandler({
  db,
  Timestamp,
});

functions.http('museWeightApi', handler);

export { handler as museWeightApi };
