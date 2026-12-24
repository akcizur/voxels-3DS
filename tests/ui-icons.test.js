import test from 'node:test';
import assert from 'node:assert/strict';
import { icon } from '../src/ui/icons.js';

test('icon kit renders crisp inline SVG with accessible decorative semantics', () => {
  const svg = icon('cube', 20, 'ui-icon');
  assert.match(svg, /^<svg class="ui-icon"/);
  assert.match(svg, /viewBox="0 0 24 24"/);
  assert.match(svg, /stroke-linecap="round"/);
  assert.match(svg, /aria-hidden="true"/);
});

test('icon kit falls back safely for unknown icon names', () => {
  assert.equal(icon('not-an-icon'), icon('cube'));
});
