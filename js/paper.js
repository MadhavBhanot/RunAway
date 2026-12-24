// ---------------------------------------------------------------------------
// THE PAPER
//
// The tooth of the sheet: fine, and the thing everything else agrees about.
// The pencil misses the paper where it stands up; watercolour pools where it
// dips. One field, sampled at opposite polarity, is why the two media look
// like they happened on the same sheet.
// ---------------------------------------------------------------------------
'use strict';

const paperGrain = R => ({
  a: noiseField(R, 150, 100),
  b: noiseField(R, 61, 41),
  lo: rr(R, 0.5, 0.6),
  span: rr(R, 0.28, 0.42)
});
