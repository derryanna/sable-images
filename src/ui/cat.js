// The helper's face: a black cat with green eyes, three moods. Fixed drawings, no outside links, no scripts.

const FACES = Object.freeze({
    hello: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M10 31C9 23 10 14 12 8C18 9 25 14 28 18C32 17 36 17 40 18C44 13 49 10 53 10C55 17 55 24 54 31C58 36 57 43 53 47C48 53 40 56 32 56C23 56 15 53 10 47C6 42 6 36 10 31Z" fill="#090b13" stroke="#8582ab" stroke-width="1.9" stroke-linejoin="round"/><path fill="#3a304d" d="M14 13C18 15 21 17 24 20L14 24C13 20 14 16 14 13ZM51 15L44 20L52 24Z"/><path fill="#56dc85" d="M13.5 34C14 29 18 27 22 28C27 28 29 31 28 36C27 41 24 43 20 42C16 42 13 39 13.5 34ZM36 34C37 30 41 29 45 29C49 29 51 31 51 34C51 38 48 41 44 41C39 41 36 38 36 34Z"/><g fill="#11171c"><ellipse cx="22.2" cy="34.6" rx="3" ry="4.8"/><ellipse cx="43.1" cy="34.7" rx="2.8" ry="4.2"/></g><g fill="#ffffff"><circle cx="21.1" cy="32.2" r="1.2"/><circle cx="42.1" cy="32.7" r="1.15"/></g><path fill="#b39ab3" d="M29 43H35Q32 47 29 43Z"/><path d="M26 47.5Q29.5 50 32 46Q35 50 40 45.8" fill="none" stroke="#8e7c9a" stroke-width="1.55" stroke-linecap="round"/></svg>',
    think: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><g transform="rotate(-8 32 32)"><path d="M10 31C9 23 10 14 12 8C18 9 25 14 28 18C32 17 36 17 40 18C44 14 50 13 55 14C55 21 55 26 54 31C58 36 57 43 53 47C48 53 40 56 32 56C23 56 15 53 10 47C6 42 6 36 10 31Z" fill="#090b13" stroke="#8582ab" stroke-width="1.9" stroke-linejoin="round"/><path fill="#3a304d" d="M14 13C18 15 21 17 24 20L14 24C13 20 14 16 14 13ZM52 17L44 20L52 24Z"/><path fill="#4ed481" d="M13.5 34C16 29 23 27 27 30C31 34 27 42 21 42C16 42 13 39 13.5 34ZM36 33C39 28 47 26 50 30C54 35 49 42 43 42C38 42 35 38 36 33Z"/><g fill="#11171c"><ellipse cx="24.5" cy="34.8" rx="2.7" ry="4.6"/><ellipse cx="47.4" cy="33.7" rx="2.7" ry="4.6"/></g><g fill="#ffffff"><circle cx="23.5" cy="32.6" r="1.15"/><circle cx="46.4" cy="31.5" r="1.15"/></g><path fill="#b39ab3" d="M29 43H35Q32 47 29 43Z"/><path d="M31 47.8Q34 49 37 46.5" fill="none" stroke="#8e7c9a" stroke-width="1.55" stroke-linecap="round"/></g></svg>',
    oops: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M10 33C7 29 5 23 5 18C13 17 20 19 25 23C29 21 35 21 39 23C44 20 51 18 59 19C58 25 56 30 54 33C58 38 57 44 53 48C48 54 40 57 32 57C23 57 15 54 10 48C6 43 6 38 10 33Z" fill="#090b13" stroke="#8582ab" stroke-width="1.9" stroke-linejoin="round"/><path fill="#3a304d" d="M9 21C14 21 18 23 21 25L12 28ZM55 22L44 25L52 28Z"/><g fill="#5fe08a"><ellipse cx="20.8" cy="36" rx="7.4" ry="8"/><ellipse cx="43.2" cy="36" rx="7.4" ry="8"/></g><g fill="#11171c"><ellipse cx="21.5" cy="36.4" rx="3.1" ry="4.9"/><ellipse cx="42.5" cy="36.4" rx="3.1" ry="4.9"/></g><g fill="#ffffff"><circle cx="20.4" cy="34" r="1.2"/><circle cx="41.4" cy="34" r="1.2"/></g><path fill="#b39ab3" d="M29 44.5H35Q32 48.5 29 44.5Z"/><path d="M28 50Q31.5 47.6 36 50" fill="none" stroke="#8e7c9a" stroke-width="1.55" stroke-linecap="round"/><path fill="#a5a9de" d="M48 7C50 10 51.5 11.8 51.5 13.5A3.5 3.5 0 0 1 44.5 13.5C44.5 11.8 46 10 48 7Z"/></svg>',
});

export const CAT_MOODS = Object.freeze(Object.keys(FACES));
/** The drawing itself, as SVG text (for tests). */
export const catMarkup = (mood) => FACES[mood] || FACES.hello;

/** The face as an element. It is decoration: the words next to it say everything, so readers of the screen skip it. */
export function cat(mood = 'hello') {
    const svg = new DOMParser().parseFromString(catMarkup(mood), 'image/svg+xml').documentElement;
    const el = document.importNode(svg, true);
    el.setAttribute('class', 'sbi-cat');
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('focusable', 'false');
    return el;
}
