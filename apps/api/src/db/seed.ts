import bcrypt from 'bcryptjs';
import { pool } from './pool.js';

async function seed() {
  console.log('Seeding Messenger demo users, chats, and stories...');
  const passwordHash = await bcrypt.hash('DemoPass123!', 10);

  const usersInput = [
    {
      email: 'maya@messenger.demo',
      name: 'Maya Lin',
      username: 'maya',
      avatarColor: '#0084ff',
      bio: 'Product Designer · Always online for quick feedback',
    },
    {
      email: 'alex@messenger.demo',
      name: 'Alex Rivera',
      username: 'alex',
      avatarColor: '#8b5cf6',
      bio: 'Full-Stack Engineer · Building real-time apps',
    },
    {
      email: 'sara@messenger.demo',
      name: 'Sara Chen',
      username: 'sara',
      avatarColor: '#ec4899',
      bio: 'Frontend Architect · Coffee & dark mode',
    },
    {
      email: 'noah@messenger.demo',
      name: 'Noah Brooks',
      username: 'noah',
      avatarColor: '#10b981',
      bio: 'Backend & Distributed Systems',
    },
  ];

  const users: Record<string, string> = {};
  for (const u of usersInput) {
    const res = await pool.query<{ id: string }>(
      `INSERT INTO chat_users (email, password_hash, name, username, avatar_color, bio)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [u.email, passwordHash, u.name, u.username, u.avatarColor, u.bio]
    );
    users[u.username] = res.rows[0].id;
  }

  // Only create demo conversations if none exist yet
  const existing = await pool.query<{ count: string }>(`SELECT count(*) FROM chat_conversations`);
  if (Number(existing.rows[0].count) === 0) {
    // 1. Direct message Maya <-> Alex
    const dmRes = await pool.query<{ id: string }>(
      `INSERT INTO chat_conversations (is_group, name, theme_color, emoji_shortcut, created_by)
       VALUES (false, '', '#0084ff', '👍', $1)
       RETURNING id`,
      [users.maya]
    );
    const dmId = dmRes.rows[0].id;

    await pool.query(
      `INSERT INTO chat_members (conversation_id, user_id, role) VALUES ($1, $2, 'member'), ($1, $3, 'member')`,
      [dmId, users.maya, users.alex]
    );

    const m1 = await pool.query<{ id: string }>(
      `INSERT INTO chat_messages (conversation_id, sender_id, message_type, content)
       VALUES ($1, $2, 'text', 'Hey Alex! Just pushed the new Messenger UI build 🚀')
       RETURNING id`,
      [dmId, users.maya]
    );
    const m2 = await pool.query<{ id: string }>(
      `INSERT INTO chat_messages (conversation_id, sender_id, reply_to_id, message_type, content)
       VALUES ($1, $2, $3, 'text', 'Looks super clean! Try voice notes, emoji reactions, or a live video call.')
       RETURNING id`,
      [dmId, users.alex, m1.rows[0].id]
    );
    await pool.query(
      `INSERT INTO chat_reactions (message_id, user_id, emoji) VALUES ($1, $2, '❤️')`,
      [m2.rows[0].id, users.maya]
    );

    // 2. Group Chat: Product Launch Squad
    const grpRes = await pool.query<{ id: string }>(
      `INSERT INTO chat_conversations (is_group, name, theme_color, emoji_shortcut, created_by)
       VALUES (true, 'Product Launch Squad', '#8b5cf6', '🔥', $1)
       RETURNING id`,
      [users.maya]
    );
    const grpId = grpRes.rows[0].id;

    await pool.query(
      `INSERT INTO chat_members (conversation_id, user_id, role)
       VALUES ($1, $2, 'admin'), ($1, $3, 'member'), ($1, $4, 'member'), ($1, $5, 'member')`,
      [grpId, users.maya, users.alex, users.sara, users.noah]
    );

    await pool.query(
      `INSERT INTO chat_messages (conversation_id, sender_id, message_type, content, is_pinned)
       VALUES ($1, $2, 'text', 'Welcome to Product Launch Squad! Pinning our kickoff thread here.', true)`,
      [grpId, users.maya]
    );
    await pool.query(
      `INSERT INTO chat_messages (conversation_id, sender_id, message_type, content)
       VALUES ($1, $2, 'text', 'Socket.IO real-time sync + Neon PostgreSQL persistence is live!')`,
      [grpId, users.sara]
    );

    // 3. Active 24h Stories
    await pool.query(
      `INSERT INTO chat_stories (user_id, caption, bg_gradient)
       VALUES
         ($1, 'Shipping real-time WebRTC calls & voice notes today!', 'linear-gradient(135deg, #0084ff, #a855f7)'),
         ($2, 'Coffee & TypeScript debugging session ☕', 'linear-gradient(135deg, #ec4899, #f59e0b)')`,
      [users.alex, users.sara]
    );
  }

  console.log('Seed complete! Demo logins (password: DemoPass123!):');
  console.log('  - maya@messenger.demo');
  console.log('  - alex@messenger.demo');
  console.log('  - sara@messenger.demo');
  console.log('  - noah@messenger.demo');
  await pool.end();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
