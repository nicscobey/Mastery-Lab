// Every function there is, called with every kind of id the other school has
// (lib/two-schools.mjs). In three files: together they take longer than a file may.
import test, { after, before } from 'node:test';
import { A, B, closeSchools, looksAcross, openSchools } from './lib/two-schools.mjs';

before(openSchools);
after(closeSchools);

test('no function, given any id of the other school, shows or changes anything of theirs, or says it exists: an admin at a school added later', () => looksAcross([[B, A, [B.admin]]]));
