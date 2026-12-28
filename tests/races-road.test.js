import { test } from 'vitest';
import { expectEveryoneFinishes, scenario } from './helpers.js';

test('scenario: full race', () => scenario('full_race'));
test.each([['titan_highway', 'sprint'], ['titan_highway', 'transform_challenge']])('%s %s: every machine finishes', expectEveryoneFinishes);
