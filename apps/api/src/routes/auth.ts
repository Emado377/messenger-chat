import bcrypt from 'bcryptjs';
import { Router } from 'express';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { queryPool } from '../db/pool.js';
import { requireAuth, signToken } from '../middleware/auth.js';

export const authRouter = Router();

const AVATAR_COLORS = ['#0084ff', '#8b5cf6', '#ec4899', '#10b981', '#f59e0b', '#ef4444'];

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(2).max(60),
  username: z
    .string()
    .min(2)
    .max(30)
    .regex(/^[a-z0-9_]+$/i, 'Username can only use letters, numbers, and underscores')
    .optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const profileSchema = z.object({
  name: z.string().min(2).max(60).optional(),
  bio: z.string().max(160).optional(),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  avatarUrl: z.string().max(500_000).optional(),
});

authRouter.post('/auth/register', async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);
    const email = body.email.toLowerCase();
    const baseUsername = (
      body.username ||
      body.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 20) ||
      'user'
    ).toLowerCase();

    const existingEmail = await queryPool(`SELECT id FROM chat_users WHERE email = $1`, [email]);
    if (existingEmail.rows.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    const existingUser = await queryPool(`SELECT id FROM chat_users WHERE username = $1`, [baseUsername]);
    const username =
      existingUser.rows.length > 0
        ? `${baseUsername}_${Math.floor(100 + Math.random() * 900)}`
        : baseUsername;

    const passwordHash = await bcrypt.hash(body.password, 10);
    const avatarColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

    const result = await queryPool<{
      id: string;
      email: string;
      name: string;
      username: string;
      avatar_color: string;
      avatar_url: string;
      bio: string;
    }>(
      `INSERT INTO chat_users (email, password_hash, name, username, avatar_color)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, email, name, username, avatar_color, avatar_url, bio`,
      [email, passwordHash, body.name.trim(), username, avatarColor]
    );

    const user = result.rows[0];
    const token = signToken({
      id: user.id,
      email: user.email,
      name: user.name,
      username: user.username,
    });
    res.status(201).json({ token, user });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/auth/login', async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const email = body.email.toLowerCase();

    const result = await queryPool<{
      id: string;
      email: string;
      name: string;
      username: string;
      avatar_color: string;
      avatar_url: string;
      bio: string;
      password_hash: string;
    }>(
      `SELECT id, email, name, username, avatar_color, avatar_url, bio, password_hash
       FROM chat_users
       WHERE email = $1`,
      [email]
    );

    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(body.password, user.password_hash))) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const token = signToken({
      id: user.id,
      email: user.email,
      name: user.name,
      username: user.username,
    });

    const { password_hash: _, ...safeUser } = user;
    res.json({ token, user: safeUser });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/auth/me', requireAuth, async (req, res, next) => {
  try {
    const result = await queryPool(
      `SELECT id, email, name, username, avatar_color, avatar_url, bio, last_seen_at
       FROM chat_users
       WHERE id = $1`,
      [req.user!.id]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

authRouter.patch('/auth/profile', requireAuth, async (req, res, next) => {
  try {
    const body = profileSchema.parse(req.body);
    const result = await queryPool(
      `UPDATE chat_users
       SET name = COALESCE($1, name),
           bio = COALESCE($2, bio),
           avatar_color = COALESCE($3, avatar_color),
           avatar_url = COALESCE($4, avatar_url)
       WHERE id = $5
       RETURNING id, email, name, username, avatar_color, avatar_url, bio`,
      [
        body.name?.trim() ?? null,
        body.bio ?? null,
        body.avatarColor ?? null,
        body.avatarUrl ?? null,
        req.user!.id,
      ]
    );
    const io = req.app.get('io') as Server | undefined;
    io?.emit('user:updated', { user: result.rows[0] });
    res.json({ user: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/users', requireAuth, async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const params: unknown[] = [req.user!.id];
    const filter = q ? `AND (name ILIKE $2 OR username ILIKE $2 OR email ILIKE $2)` : '';
    if (q) params.push(`%${q}%`);

    const result = await queryPool(
      `SELECT id, name, username, email, avatar_color, avatar_url, bio, last_seen_at
       FROM chat_users
       WHERE id <> $1 ${filter}
       ORDER BY name ASC
       LIMIT 30`,
      params
    );
    res.json({ users: result.rows });
  } catch (err) {
    next(err);
  }
});
