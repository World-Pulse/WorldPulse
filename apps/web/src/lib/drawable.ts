/**
 * Words the share pictures can draw (Nov 29, 2026). The pictures' renderer can't shape Arabic, Hebrew, Indic, East
 * Asian and other complex scripts: Sudan's newest story had an Arabic headline, and its picture broke partway through
 * being sent (nginx answered 502). Latin, Greek and Cyrillic letters, digits, punctuation and common symbols draw.
 * No imports: the share menus' posts use it too, so a post names only what its picture shows.
 */

const UNDRAWABLE = /[\u0590-\u1DFF\u2C00-\u2DFF\u2E80-\uFFFF\u{10000}-\u{10FFFF}]/u
const UNDRAWABLE_ALL = new RegExp(UNDRAWABLE.source, 'gu')

/** True when the share pictures can draw every character of the text */
export const drawable = (text: string): boolean => !UNDRAWABLE.test(text)

/** What of the text the pictures can draw, its spaces tidied ('' when nothing) */
export const drawablePart = (text: string): string => text.replace(UNDRAWABLE_ALL, ' ').replace(/\s+/g, ' ').trim()
