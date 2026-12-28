import { test } from 'vitest';
import { expectEveryoneFinishes } from './helpers.js';

test.each([['nexus_city', 'circuit'], ['nexus_city', 'transform_challenge'], ['verdant_wild', 'offroad']])('%s %s: every machine finishes', expectEveryoneFinishes);
