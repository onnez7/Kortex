export const authLoginSchema = {
  body: {
    type: 'object',
    required: ['username', 'password'],
    additionalProperties: true,
    properties: {
      username: { type: 'string', minLength: 1, maxLength: 160 },
      password: { type: 'string', minLength: 1, maxLength: 512 },
      botTrap: { type: 'string', maxLength: 256 },
    },
  },
} as const;

export const authRegisterSchema = {
  body: {
    type: 'object',
    required: ['username', 'password'],
    additionalProperties: true,
    properties: {
      username: { type: 'string', minLength: 1, maxLength: 160 },
      password: { type: 'string', minLength: 1, maxLength: 512 },
      botTrap: { type: 'string', maxLength: 256 },
    },
  },
} as const;

export const syncBodySchema = {
  body: {
    type: 'object',
    additionalProperties: true,
    properties: {
      clientId: { type: 'string', maxLength: 128 },
      lastSyncUsn: { type: 'number', minimum: 0 },
      includeMediaManifest: { type: 'boolean' },
      changes: {
        type: 'object',
        additionalProperties: true,
        properties: {
          decks: {
            type: 'array',
            maxItems: 50000,
            items: { type: 'object', additionalProperties: true },
          },
          deckConfigs: {
            type: 'array',
            maxItems: 5000,
            items: { type: 'object', additionalProperties: true },
          },
          notetypes: {
            type: 'array',
            maxItems: 5000,
            items: { type: 'object', additionalProperties: true },
          },
          notes: {
            type: 'array',
            maxItems: 100000,
            items: { type: 'object', additionalProperties: true },
          },
          cards: {
            type: 'array',
            maxItems: 200000,
            items: { type: 'object', additionalProperties: true },
          },
          revlogs: {
            type: 'array',
            maxItems: 200000,
            items: { type: 'object', additionalProperties: true },
          },
          hashiNotes: {
            type: 'array',
            maxItems: 50000,
            items: { type: 'object', additionalProperties: true },
          },
          settings: { type: 'object', additionalProperties: true },
        },
      },
    },
  },
} as const;

export const reviewBodySchema = {
  body: {
    type: 'object',
    required: ['cardId', 'rating'],
    additionalProperties: true,
    properties: {
      cardId: { type: 'string', minLength: 1, maxLength: 128 },
      rating: { type: 'integer', minimum: 1, maximum: 4 },
      durationMs: { type: 'number', minimum: 0, maximum: 3600000 },
    },
  },
} as const;

export const deckCreateSchema = {
  body: {
    type: 'object',
    required: ['name'],
    additionalProperties: true,
    properties: {
      id: { type: 'string', maxLength: 128 },
      name: { type: 'string', minLength: 1, maxLength: 240 },
      description: { type: 'string', maxLength: 4000 },
      icon: { type: 'string', maxLength: 64 },
      accentColor: { type: 'string', maxLength: 64 },
      favorite: { type: 'boolean' },
      newLimitPerDay: { type: 'number', minimum: 0, maximum: 9999 },
      reviewLimitPerDay: { type: 'number', minimum: 0, maximum: 99999 },
      presetId: { type: 'string', maxLength: 128 },
      isFiltered: { type: 'boolean' },
    },
  },
} as const;

export const noteCreateSchema = {
  body: {
    type: 'object',
    required: ['deckId', 'notetypeId', 'fields'],
    additionalProperties: true,
    properties: {
      deckId: { type: 'string', minLength: 1, maxLength: 128 },
      notetypeId: { type: 'string', minLength: 1, maxLength: 128 },
      fields: {
        type: 'array',
        minItems: 1,
        maxItems: 64,
        items: { type: 'string' },
      },
      tags: {
        type: 'array',
        maxItems: 200,
        items: { type: 'string', maxLength: 128 },
      },
    },
  },
} as const;

export const csvImportSchema = {
  body: {
    type: 'object',
    required: ['deckId', 'notetypeId', 'rows'],
    additionalProperties: true,
    properties: {
      deckId: { type: 'string', minLength: 1, maxLength: 128 },
      notetypeId: { type: 'string', minLength: 1, maxLength: 128 },
      rows: {
        type: 'array',
        maxItems: 100000,
        items: {
          type: 'object',
          additionalProperties: true,
          properties: {
            fields: { type: 'array', maxItems: 64, items: { type: 'string' } },
            tags: { type: 'array', maxItems: 200, items: { type: 'string', maxLength: 128 } },
          },
        },
      },
    },
  },
} as const;

export const cleanMediaSchema = {
  body: {
    type: 'object',
    additionalProperties: true,
    properties: {
      filenames: {
        type: 'array',
        maxItems: 10000,
        items: { type: 'string', maxLength: 512 },
      },
    },
  },
} as const;

export const bugReportCreateSchema = {
  body: {
    type: 'object',
    required: ['title', 'description'],
    additionalProperties: true,
    properties: {
      category: { type: 'string', maxLength: 40 },
      title: { type: 'string', minLength: 1, maxLength: 240 },
      description: { type: 'string', minLength: 1, maxLength: 10000 },
      pageUrl: { type: 'string', maxLength: 1024 },
      userAgent: { type: 'string', maxLength: 512 },
    },
  },
} as const;

export const bugReportStatusSchema = {
  body: {
    type: 'object',
    required: ['status'],
    additionalProperties: true,
    properties: {
      status: { type: 'string', enum: ['open', 'resolved', 'dismissed'] },
    },
  },
} as const;

export const shareCreateSchema = {
  body: {
    type: 'object',
    required: ['deckId'],
    additionalProperties: true,
    properties: {
      deckId: { type: 'string', minLength: 1, maxLength: 128 },
      title: { type: 'string', maxLength: 240 },
      description: { type: 'string', maxLength: 4000 },
      defaultParentPrefix: { type: 'string', maxLength: 200 },
      includeSubdecks: { type: 'boolean' },
      isPublic: { type: 'boolean' },
    },
  },
} as const;

export const sharePatchSchema = {
  body: {
    type: 'object',
    additionalProperties: true,
    properties: {
      title: { type: 'string', maxLength: 240 },
      description: { type: 'string', maxLength: 4000 },
      defaultParentPrefix: { type: 'string', maxLength: 200 },
      includeSubdecks: { type: 'boolean' },
      isPublic: { type: 'boolean' },
    },
  },
} as const;

export const shareImportSchema = {
  body: {
    type: ['object', 'null'],
    additionalProperties: true,
    properties: {
      targetParentPrefix: { type: 'string', maxLength: 200 },
    },
  },
} as const;

export const socialProfileSchema = {
  body: {
    type: 'object',
    additionalProperties: true,
    properties: {
      handle: { type: 'string', maxLength: 64 },
      bio: { type: 'string', maxLength: 500 },
      isPublic: { type: 'boolean' },
      displayName: { type: 'string', maxLength: 120 },
      avatarUrl: { type: 'string', maxLength: 300000 },
      bannerUrl: { type: 'string', maxLength: 300000 },
    },
  },
} as const;

export const socialNudgeSchema = {
  body: {
    type: 'object',
    additionalProperties: true,
    properties: {
      kind: { type: 'string', enum: ['encourage', 'congrats', 'streak_alert'] },
      message: { type: 'string', maxLength: 400 },
    },
  },
} as const;

export const updateNoteSchema = {
  body: {
    type: 'object',
    additionalProperties: true,
    properties: {
      notetypeId: { type: 'string', minLength: 1, maxLength: 128 },
      deckId: { type: 'string', minLength: 1, maxLength: 128 },
      fields: {
        type: 'array',
        minItems: 1,
        maxItems: 64,
        items: { type: 'string', maxLength: 500000 },
      },
      tags: {
        type: 'array',
        maxItems: 500,
        items: { type: 'string', maxLength: 128 },
      },
    },
  },
} as const;

export const updateSettingsSchema = {
  body: {
    type: 'object',
    additionalProperties: true,
  },
} as const;

export const ankiwebConnectSchema = {
  body: {
    type: 'object',
    required: ['username', 'password'],
    additionalProperties: true,
    properties: {
      username: { type: 'string', minLength: 1, maxLength: 200 },
      password: { type: 'string', minLength: 1, maxLength: 512 },
      endpoint: { type: 'string', maxLength: 512 },
      mockHkeyForTest: { type: 'string', maxLength: 256 },
    },
  },
} as const;
