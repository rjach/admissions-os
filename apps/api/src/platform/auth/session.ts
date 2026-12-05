import type { FastifyRequest } from 'fastify';
import type { Actor } from '../context';

/**
 * Turns a request into the person acting, or null when nobody is signed in.
 * The organisation and role come from the server-side session and membership,
 * never from anything the client sends.
 */
export type SessionResolver = (request: FastifyRequest) => Promise<Actor | null>;

/**
 * Used until sign-in is built. Nobody is ever signed in, so every tenant route
 * answers "unauthenticated". Fail closed: an unfinished login must not be an
 * open door.
 */
export const noSessionsYet: SessionResolver = () => Promise.resolve(null);
