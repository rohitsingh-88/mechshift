import { test } from 'vitest';
import { expectEveryoneFinishes } from './helpers.js';

test.each([['ember_dunes', 'circuit'], ['ironworks_nine', 'circuit'], ['ironworks_nine', 'transform_challenge']])('%s %s: every machine finishes', expectEveryoneFinishes);
