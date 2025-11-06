require('dotenv').config();
const express = require('express');
const { Telegraf, session } = require('telegraf');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Инициализация бота
const botToken = process.env.BOT_TOKEN;
if (!botToken) {
  console.log('Укажи BOT_TOKEN в .env');
  process.exit(1);
}

const bot = new Telegraf(botToken);

// Временное хранилище для данных пользователей (вместо session)
const userStates = new Map();

// Получить состояние пользователя
const getUserState = (userId) => {
  if (!userStates.has(userId)) {
    userStates.set(userId, {});
  }
  return userStates.get(userId);
};

// Установить состояние пользователя
const setUserState = (userId, state) => {
  userStates.set(userId, state);
};

// Очистить состояние пользователя
const clearUserState = (userId) => {
  userStates.delete(userId);
};

// Добавляем middleware для сессий (оставляем для совместимости)
bot.use(session());

// helpers
const getOrCreateUser = (ctx) => {
  try {
  const user = ctx.from;
  db.prepare(`
    INSERT OR IGNORE INTO users (user_id, first_name, username)
    VALUES (?, ?, ?)
  `).run(user.id, user.first_name || '', user.username || '');
  return user;
  } catch (error) {
    console.error('Error in getOrCreateUser:', error);
    return null;
  }
};

const getUserLanguage = (userId) => {
  try {
    const result = db.prepare('SELECT language FROM user_settings WHERE user_id = ?').get(userId);
    return result ? result.language : 'ru';
  } catch (error) {
    console.error('Error getting user language:', error);
    return 'ru';
  }
};

const setUserLanguage = (userId, language) => {
  try {
    db.prepare(`
      INSERT OR REPLACE INTO user_settings (user_id, language)
      VALUES (?, ?)
    `).run(userId, language);
  } catch (error) {
    console.error('Error setting user language:', error);
  }
};

// Получаем категории для inline кнопок
const getCategoryInlineButtons = (type) => {
  const categories = db.prepare(`
    SELECT id, name FROM categories 
    WHERE type = ? 
    ORDER BY name
  `).all(type);
  
  const buttons = categories.map(cat => 
    [{ text: cat.name, callback_data: `category_${cat.id}` }]
  );
  
  return { inline_keyboard: buttons };
};

// Главное меню
const mainMenu = () => ({
  keyboard: [
    [{ text: '🚀 Старт' }]
  ],
  resize_keyboard: true
});

// Обработчики команд
bot.start(async (ctx) => {
  const user = getOrCreateUser(ctx);
  if (!user) return;
  
  const inviteCode = ctx.startPayload;
  
  if (inviteCode && inviteCode.startsWith('invite_')) {
    const code = inviteCode.replace('invite_', '');
    const invite = db.prepare('SELECT * FROM invitations WHERE invite_code = ? AND is_active = 1').get(code);
    
    if (invite) {
      // Пользователь присоединился по приглашению
      ctx.reply(`🎉 <b>Добро пожаловать!</b>\n\nВы присоединились к финансовому боту по приглашению!`, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '💰 Доход', callback_data: 'add_income' },
              { text: '💸 Расход', callback_data: 'add_expense' }
            ],
            [
              { text: '📊 Отчет', callback_data: 'view_report' },
              { text: '📁 Категории', callback_data: 'view_categories' }
            ],
            [
              { text: '💱 Конвертация валют', callback_data: 'currency_conversion' }
            ],
            [
              { text: '👥 Пригласить пользователя', callback_data: 'invite_user' },
              { text: '⚙️ Управление', callback_data: 'manage_invites' }
            ],
            [
              { text: '🗑️ Очистить историю', callback_data: 'clear_history' }
            ]
          ]
        }
      });
      return;
    }
  }
  
  // Обычное приветствие
  ctx.reply(`🎯 <b>Добро пожаловать в финансовый бот!</b>\n\n💰 Управляйте своими финансами легко и удобно!\n\n<b>Возможности:</b>\n• 💸 Учет доходов и расходов\n• 💱 Поддержка UAH и USD\n• 📊 Детальная отчетность\n• 👥 Совместное ведение бюджета\n• 🌐 Многоязычность\n\nНажмите <b>🚀 Старт</b> для начала работы!`, {
    parse_mode: 'HTML',
    reply_markup: mainMenu()
  });
});

// Обработчик кнопки Старт
bot.hears('🚀 Старт', (ctx) => {
  ctx.reply('🎯 <b>Выберите действие:</b>', {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '💰 Доход', callback_data: 'add_income' },
          { text: '💸 Расход', callback_data: 'add_expense' }
        ],
        [
          { text: '📊 Отчет', callback_data: 'view_report' },
          { text: '📁 Категории', callback_data: 'view_categories' }
        ],
        [
          { text: '💱 Конвертация валют', callback_data: 'currency_conversion' }
        ],
        [
          { text: '👥 Пригласить пользователя', callback_data: 'invite_user' },
          { text: '⚙️ Управление', callback_data: 'manage_invites' }
        ],
        [
          { text: '🗑️ Очистить историю', callback_data: 'clear_history' }
        ]
      ]
    },
    parse_mode: 'HTML'
  });
});

// Обработчики inline кнопок
bot.action('add_income', (ctx) => {
  ctx.reply('💵 <b>Выберите валюту для дохода:</b>', {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🇺🇦 Гривна (₴)', callback_data: 'currency_UAH_income' },
          { text: '🇺🇸 Доллар ($)', callback_data: 'currency_USD_income' }
        ],
        [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
      ]
    },
    parse_mode: 'HTML'
  });
});

bot.action('add_expense', (ctx) => {
  const userId = ctx.from.id;
  setUserState(userId, { step: 'choose_category', type: 'expense', currency: 'UAH', isShared: false });
  ctx.reply('🇺🇦 <b>Выбери категорию расхода ₴:</b>', { 
    reply_markup: getCategoryInlineButtons('expense'),
    parse_mode: 'HTML' 
  });
});

bot.action('view_report', async (ctx) => {
  const user = getOrCreateUser(ctx);
  if (!user) return;

  const transactions = db.prepare(`
    SELECT t.*, c.name as category_name 
    FROM transactions t 
    LEFT JOIN categories c ON t.category_id = c.id 
    WHERE t.user_id = ? 
    ORDER BY t.created_at DESC
  `).all(user.id);

  let totalIncomeUAH = 0;
  let totalExpenseUAH = 0;
  let totalIncomeUSD = 0;
  let totalExpenseUSD = 0;

  transactions.forEach(t => {
    if (t.type === 'income') {
      if (t.currency === 'UAH') totalIncomeUAH += t.amount;
      else totalIncomeUSD += t.amount;
    } else {
      if (t.currency === 'UAH') totalExpenseUAH += t.amount;
      else totalExpenseUSD += t.amount;
    }
  });

  const balanceUAH = totalIncomeUAH - totalExpenseUAH;
  const balanceUSD = totalIncomeUSD - totalExpenseUSD;

  let report = '📊 <b>Финансовый отчет</b>\n\n';
  
  report += `💰 <b>Доходы:</b>\n`;
  report += `🇺🇦 Гривны: <b>${totalIncomeUAH.toFixed(2)}₴</b>\n`;
  report += `🇺🇸 Доллары: <b>${totalIncomeUSD.toFixed(2)}$</b>\n\n`;
  
  report += `💸 <b>Расходы:</b>\n`;
  report += `🇺🇦 Гривны: <b>${totalExpenseUAH.toFixed(2)}₴</b>\n`;
  report += `🇺🇸 Доллары: <b>${totalExpenseUSD.toFixed(2)}$</b>\n\n`;
  
  report += `💳 <b>Общий баланс:</b>\n`;
  report += `🇺🇦 Гривны: <b>${balanceUAH.toFixed(2)}₴</b>\n`;
  report += `🇺🇸 Доллары: <b>${balanceUSD.toFixed(2)}$</b>`;

  ctx.reply(report, { 
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔙 Назад', callback_data: 'cancel_operation' }]
      ]
    }
  });
});

bot.action('view_categories', (ctx) => {
  const incomeCategories = db.prepare(`
    SELECT name FROM categories WHERE type = 'income' ORDER BY name
  `).all();
  
  const expenseCategories = db.prepare(`
    SELECT name FROM categories WHERE type = 'expense' ORDER BY name
  `).all();

  let categories = '📁 <b>Категории</b>\n\n';
  
  categories += '💰 <b>Доходы:</b>\n';
  incomeCategories.forEach(cat => {
    categories += `• ${cat.name}\n`;
  });
  
  categories += '\n💸 <b>Расходы:</b>\n';
  expenseCategories.forEach(cat => {
    categories += `• ${cat.name}\n`;
  });

  ctx.reply(categories, { 
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔙 Назад', callback_data: 'cancel_operation' }]
      ]
    }
  });
});

bot.action('currency_conversion', (ctx) => {
  ctx.reply('💱 <b>Конвертация валют</b>\n\nВыберите направление конвертации:', {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🇺🇦 → 🇺🇸 Гривны в Доллары', callback_data: 'convert_UAH_to_USD' },
          { text: '🇺🇸 → 🇺🇦 Доллары в Гривны', callback_data: 'convert_USD_to_UAH' }
        ],
        [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
      ]
    },
    parse_mode: 'HTML'
  });
});

bot.action('invite_user', (ctx) => {
  const user = getOrCreateUser(ctx);
  if (!user) return;

  const inviteCode = Math.random().toString(36).substring(2, 15);
  const botUsername = ctx.botInfo?.username || ctx.me?.username || '';
  const inviteLink = `https://t.me/${botUsername}?start=invite_${inviteCode}`;
  
  db.prepare(`
    INSERT INTO invitations (invite_code, created_by, created_at, is_active)
    VALUES (?, ?, datetime('now'), 1)
  `).run(inviteCode, user.id);

  ctx.reply(`🎉 <b>Приглашение создано!</b>\n\n🔗 <b>Ссылка для приглашения:</b>\n<code>${inviteLink}</code>\n\n📋 <b>Код приглашения:</b> <code>${inviteCode}</code>\n\nПоделитесь этой ссылкой с друзьями, чтобы они могли присоединиться к вашему финансовому боту!`, {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔙 Назад', callback_data: 'cancel_operation' }]
      ]
    }
  });
});

bot.action('manage_invites', (ctx) => {
  ctx.reply('⚙️ <b>Управление</b>\n\nВыберите действие:', {
    reply_markup: {
      inline_keyboard: [
        [{ text: '👥 Мои приглашения', callback_data: 'view_my_invites' }],
        [{ text: '🌐 Сменить язык', callback_data: 'change_language' }],
        [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
      ]
    },
    parse_mode: 'HTML'
  });
});

bot.action('view_my_invites', (ctx) => {
  const user = getOrCreateUser(ctx);
  if (!user) return;

  const invites = db.prepare(`
    SELECT invite_code, created_at, is_active 
    FROM invitations 
    WHERE created_by = ? 
    ORDER BY created_at DESC
  `).all(user.id);

  let invitesText = '👥 <b>Мои приглашения</b>\n\n';
  
  if (invites.length === 0) {
    invitesText += 'У вас пока нет активных приглашений.';
  } else {
    const botUsername = ctx.botInfo?.username || ctx.me?.username || '';
    invites.forEach(invite => {
      const status = invite.is_active ? '✅ Активно' : '❌ Неактивно';
      const link = `https://t.me/${botUsername}?start=invite_${invite.invite_code}`;
      invitesText += `🔗 <b>${invite.invite_code}</b>\n`;
      invitesText += `📅 ${invite.created_at}\n`;
      invitesText += `${status}\n`;
      invitesText += `<code>${link}</code>\n\n`;
    });
  }

  ctx.reply(invitesText, {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔙 Назад', callback_data: 'manage_invites' }]
      ]
    }
  });
});

bot.action('change_language', (ctx) => {
  ctx.reply('🌐 <b>Выберите язык</b>\n\nChoose language\n\nОберіть мову:', {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🇷🇺 Русский', callback_data: 'lang_ru' },
          { text: '🇺🇸 English', callback_data: 'lang_en' }
        ],
        [
          { text: '🇺🇦 Українська', callback_data: 'lang_uk' }
        ],
        [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
      ]
    },
    parse_mode: 'HTML'
  });
});

bot.action(/^lang_(ru|en|uk)$/, (ctx) => {
  const user = getOrCreateUser(ctx);
  if (!user) return;

  const language = ctx.match[1];
  setUserLanguage(user.id, language);
  
  const messages = {
    ru: '🇷🇺 Язык изменен на русский!',
    en: '🇺🇸 Language changed to English!',
    uk: '🇺🇦 Мову змінено на українську!'
  };

  ctx.reply(messages[language], {
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔙 Назад', callback_data: 'cancel_operation' }]
      ]
    }
  });
});

bot.action('clear_history', (ctx) => {
  ctx.reply('⚠️ <b>Очистка истории</b>\n\nВы уверены, что хотите удалить ВСЕ данные?\n\nЭто действие нельзя отменить!', {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '✅ Да, удалить все', callback_data: 'confirm_clear' },
          { text: '❌ Отмена', callback_data: 'cancel_operation' }
        ]
      ]
    },
    parse_mode: 'HTML'
  });
});

bot.action('confirm_clear', (ctx) => {
  const user = getOrCreateUser(ctx);
  if (!user) return;

  db.prepare('DELETE FROM transactions WHERE user_id = ?').run(user.id);
  db.prepare('DELETE FROM invitations WHERE created_by = ?').run(user.id);
  db.prepare('DELETE FROM user_settings WHERE user_id = ?').run(user.id);

  ctx.reply('🗑️ <b>История очищена!</b>\n\nВсе ваши данные удалены.', {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🚀 Начать заново', callback_data: 'cancel_operation' }]
      ]
    }
  });
});

bot.action('cancel_operation', (ctx) => {
  if (ctx.from) clearUserState(ctx.from.id);
  ctx.session = {};
  ctx.reply('🎯 <b>Выберите действие:</b>', {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '💰 Доход', callback_data: 'add_income' },
          { text: '💸 Расход', callback_data: 'add_expense' }
        ],
        [
          { text: '📊 Отчет', callback_data: 'view_report' },
          { text: '📁 Категории', callback_data: 'view_categories' }
        ],
        [
          { text: '💱 Конвертация валют', callback_data: 'currency_conversion' }
        ],
        [
          { text: '👥 Пригласить пользователя', callback_data: 'invite_user' },
          { text: '⚙️ Управление', callback_data: 'manage_invites' }
        ],
        [
          { text: '🗑️ Очистить историю', callback_data: 'clear_history' }
        ]
      ]
    },
    parse_mode: 'HTML'
  });
});

// Обработчики выбора валюты
bot.action('currency_UAH_income', (ctx) => {
  const userId = ctx.from.id;
  setUserState(userId, { step: 'choose_category', type: 'income', currency: 'UAH', isShared: false });
  ctx.reply('🇺🇦 <b>Выбери категорию дохода ₴:</b>', { 
    reply_markup: getCategoryInlineButtons('income'),
    parse_mode: 'HTML' 
  });
});

bot.action('currency_USD_income', (ctx) => {
  const userId = ctx.from.id;
  setUserState(userId, { step: 'choose_category', type: 'income', currency: 'USD', isShared: false });
  ctx.reply('🇺🇸 <b>Выбери категорию дохода $:</b>', { 
    reply_markup: getCategoryInlineButtons('income'),
    parse_mode: 'HTML' 
  });
});

// Обработчики выбора категории
bot.action(/^category_(\d+)$/, (ctx) => {
  const userId = ctx.from.id;
  const categoryId = parseInt(ctx.match[1]);
  const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(categoryId);
  
  if (!category) {
    ctx.reply('❌ Категория не найдена');
    return;
  }
  
  // Получаем текущее состояние пользователя
  const userState = getUserState(userId);
  
  // Обновляем состояние
  userState.categoryId = categoryId;
  userState.step = 'enter_amount';
  setUserState(userId, userState);
  
  const currencySymbol = userState.currency === 'UAH' ? '₴' : '$';
  const currencyFlag = userState.currency === 'UAH' ? '🇺🇦' : '🇺🇸';
  
  ctx.reply(`${currencyFlag} <b>${category.name} ${currencySymbol}</b>\n\nВведите сумму:`, {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
      ]
    }
  });
});

// Обработчики конвертации валют
bot.action('convert_UAH_to_USD', (ctx) => {
  ctx.session = { step: 'convert_from', fromCurrency: 'UAH', toCurrency: 'USD' };
  ctx.reply('🇺🇦 <b>Конвертация: Гривны → Доллары</b>\n\nВведите сумму в гривнах:', {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
      ]
    }
  });
});

bot.action('convert_USD_to_UAH', (ctx) => {
  ctx.session = { step: 'convert_from', fromCurrency: 'USD', toCurrency: 'UAH' };
  ctx.reply('🇺🇸 <b>Конвертация: Доллары → Гривны</b>\n\nВведите сумму в долларах:', {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
      ]
    }
  });
});

// Обработчик пропуска комментария
bot.action('skip_comment', (ctx) => {
  try {
    const user = getOrCreateUser(ctx);
    if (!user) return;

    const userId = user.id;
    const userState = getUserState(userId);

    if (!userState || !userState.type || !userState.categoryId || !userState.amount || !userState.currency) {
      console.error('Missing user state data in skip_comment:', userState);
      ctx.reply('❌ Сессия потеряна. Начните заново с /start', {
        reply_markup: {
          inline_keyboard: [
            [{ text: '🚀 Начать заново', callback_data: 'cancel_operation' }]
          ]
        }
      });
      return;
    }

    const { type, categoryId, amount, currency } = userState;
    
    const category = db.prepare('SELECT name FROM categories WHERE id = ?').get(categoryId);
    
    if (!category) {
      console.error('Category not found in skip_comment:', categoryId);
      ctx.reply('❌ Категория не найдена. Начните заново с /start', {
        reply_markup: {
          inline_keyboard: [
            [{ text: '🚀 Начать заново', callback_data: 'cancel_operation' }]
          ]
        }
      });
      clearUserState(userId);
      return;
    }
    
    db.prepare(`
      INSERT INTO transactions (user_id, type, category_id, amount, currency, is_shared)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(user.id, type, categoryId, amount, currency, 0);

    const currencySymbol = currency === 'UAH' ? '₴' : '$';
    const currencyFlag = currency === 'UAH' ? '🇺🇦' : '🇺🇸';
    
    ctx.reply(`✅ <b>${type === 'income' ? 'Доход' : 'Расход'} добавлен!</b>\n\n${currencyFlag} <b>${category.name}</b>\n💰 Сумма: <b>${amount}${currencySymbol}</b>`, {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔙 Главное меню', callback_data: 'cancel_operation' }]
        ]
      }
    });

    clearUserState(userId);
  } catch (error) {
    console.error('Error in skip_comment handler:', error);
    console.error('User state:', getUserState(ctx.from.id));
    ctx.reply('❌ Ошибка при сохранении. Попробуйте начать заново с /start', {
      reply_markup: {
        inline_keyboard: [
          [{ text: '🚀 Начать заново', callback_data: 'cancel_operation' }]
        ]
      }
    });
    if (ctx.from) clearUserState(ctx.from.id);
  }
});

// Обработка текстовых сообщений
bot.on('text', (ctx) => {
  const user = getOrCreateUser(ctx);
  if (!user) return;

  if (ctx.session?.step === 'choose_category') {
    // Проверяем, является ли ввод числом
    const amount = parseFloat(ctx.message.text);
    if (!isNaN(amount) && amount > 0) {
      // Автоматически выбираем первую доступную категорию
      const categories = db.prepare(`
        SELECT id FROM categories 
        WHERE type = ? 
        ORDER BY name
        LIMIT 1
      `).all(ctx.session.type);
      
      if (categories.length > 0) {
        ctx.session.categoryId = categories[0].id;
        ctx.session.amount = amount;
        ctx.session.step = 'enter_comment';
        
        const category = db.prepare('SELECT name FROM categories WHERE id = ?').get(categories[0].id);
        const currencySymbol = ctx.session.currency === 'UAH' ? '₴' : '$';
        const currencyFlag = ctx.session.currency === 'UAH' ? '🇺🇦' : '🇺🇸';
        
        ctx.reply(`${currencyFlag} <b>${category.name} ${currencySymbol}</b>\n💰 Сумма: <b>${amount}${currencySymbol}</b>\n\nВведите комментарий (или нажмите "Пропустить"):`, {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '⏭️ Пропустить', callback_data: 'skip_comment' }],
              [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
            ]
          }
        });
        return;
      }
    }
    
    ctx.reply('Пожалуйста, выбери категорию из списка выше.');
    return;
  }

  const userId = user.id;
  const userState = getUserState(userId);
  
  if (userState?.step === 'enter_amount') {
    const amount = parseFloat(ctx.message.text);
    if (isNaN(amount) || amount <= 0) {
      ctx.reply('❌ Введите корректную сумму (больше 0)');
      return;
    }
    
    userState.amount = amount;
    userState.step = 'enter_comment';
    setUserState(userId, userState);
    
    const category = db.prepare('SELECT name FROM categories WHERE id = ?').get(userState.categoryId);
    const currencySymbol = userState.currency === 'UAH' ? '₴' : '$';
    const currencyFlag = userState.currency === 'UAH' ? '🇺🇦' : '🇺🇸';
    
    ctx.reply(`${currencyFlag} <b>${category.name} ${currencySymbol}</b>\n💰 Сумма: <b>${amount}${currencySymbol}</b>\n\nВведите комментарий (или нажмите "Пропустить"):`, {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '⏭️ Пропустить', callback_data: 'skip_comment' }],
          [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
        ]
      }
    });
    return;
  }

  if (userState?.step === 'enter_comment') {
    try {
      const { type, categoryId, amount, currency } = userState;
      
      if (!type || !categoryId || !amount || !currency) {
        console.error('Missing user state data:', userState);
        ctx.reply('❌ Сессия потеряна. Начните заново с /start');
        clearUserState(userId);
        return;
      }
      
      const category = db.prepare('SELECT name FROM categories WHERE id = ?').get(categoryId);
      
      if (!category) {
        console.error('Category not found:', categoryId);
        ctx.reply('❌ Категория не найдена. Начните заново с /start');
        clearUserState(userId);
        return;
      }
      
      db.prepare(`
        INSERT INTO transactions (user_id, type, category_id, amount, currency, note, is_shared)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(user.id, type, categoryId, amount, currency, ctx.message.text, 0);

      const currencySymbol = currency === 'UAH' ? '₴' : '$';
      const currencyFlag = currency === 'UAH' ? '🇺🇦' : '🇺🇸';
      
      ctx.reply(`✅ <b>${type === 'income' ? 'Доход' : 'Расход'} добавлен!</b>\n\n${currencyFlag} <b>${category.name}</b>\n💰 Сумма: <b>${amount}${currencySymbol}</b>\n📝 Комментарий: <b>${ctx.message.text}</b>`, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔙 Главное меню', callback_data: 'cancel_operation' }]
          ]
        }
      });

      clearUserState(userId);
      return;
    } catch (error) {
      console.error('Error in enter_comment handler:', error);
      ctx.reply('❌ Ошибка при сохранении. Попробуйте еще раз или начните с /start');
      clearUserState(userId);
      return;
    }
  }

  if (ctx.session?.step === 'convert_from') {
    const amount = parseFloat(ctx.message.text);
    if (isNaN(amount) || amount <= 0) {
      ctx.reply('❌ Введите корректную сумму (больше 0)');
      return;
    }
    
    ctx.session.fromAmount = amount;
    ctx.session.step = 'convert_to';
    
    const fromSymbol = ctx.session.fromCurrency === 'UAH' ? '₴' : '$';
    const toSymbol = ctx.session.toCurrency === 'UAH' ? '₴' : '$';
    const fromFlag = ctx.session.fromCurrency === 'UAH' ? '🇺🇦' : '🇺🇸';
    const toFlag = ctx.session.toCurrency === 'UAH' ? '🇺🇦' : '🇺🇸';
    
    ctx.reply(`${fromFlag} <b>Сумма: ${amount}${fromSymbol}</b>\n\n${toFlag} Введите сумму, которую вы получили (${toSymbol}):`, {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '❌ Отмена', callback_data: 'cancel_operation' }]
        ]
      }
    });
    return;
  }

  if (ctx.session?.step === 'convert_to') {
    const toAmount = parseFloat(ctx.message.text);
    if (isNaN(toAmount) || toAmount <= 0) {
      ctx.reply('❌ Введите корректную сумму (больше 0)');
      return;
    }
    
    const { fromCurrency, toCurrency, fromAmount } = ctx.session;
    
    // Добавляем транзакции для конвертации
    const fromCategory = db.prepare(`
      SELECT id FROM categories 
      WHERE type = 'expense' AND name = 'Конвертация валют'
    `).get();
    
    const toCategory = db.prepare(`
      SELECT id FROM categories 
      WHERE type = 'income' AND name = 'Конвертация валют'
    `).get();
    
    if (fromCategory && toCategory) {
      // Списание с исходной валюты
      db.prepare(`
        INSERT INTO transactions (user_id, type, category_id, amount, currency, note, is_shared)
        VALUES (?, 'expense', ?, ?, ?, ?, 0)
      `).run(user.id, fromCategory.id, fromAmount, fromCurrency, `Конвертация в ${toCurrency}`);
      
      // Зачисление в целевую валюту
      db.prepare(`
        INSERT INTO transactions (user_id, type, category_id, amount, currency, note, is_shared)
        VALUES (?, 'income', ?, ?, ?, ?, 0)
      `).run(user.id, toCategory.id, toAmount, toCurrency, `Конвертация из ${fromCurrency}`);
    }
    
    const fromSymbol = fromCurrency === 'UAH' ? '₴' : '$';
    const toSymbol = toCurrency === 'UAH' ? '₴' : '$';
    const fromFlag = fromCurrency === 'UAH' ? '🇺🇦' : '🇺🇸';
    const toFlag = toCurrency === 'UAH' ? '🇺🇦' : '🇺🇸';
    
    ctx.reply(`✅ <b>Конвертация выполнена!</b>\n\n${fromFlag} Списано: <b>${fromAmount}${fromSymbol}</b>\n${toFlag} Зачислено: <b>${toAmount}${toSymbol}</b>`, {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔙 Главное меню', callback_data: 'cancel_operation' }]
        ]
      }
    });

    ctx.session = {};
    return;
  }

  // Если не обработано, показываем главное меню
  ctx.reply('🎯 <b>Выберите действие:</b>', {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '💰 Доход', callback_data: 'add_income' },
          { text: '💸 Расход', callback_data: 'add_expense' }
        ],
        [
          { text: '📊 Отчет', callback_data: 'view_report' },
          { text: '📁 Категории', callback_data: 'view_categories' }
        ],
        [
          { text: '💱 Конвертация валют', callback_data: 'currency_conversion' }
        ],
        [
          { text: '👥 Пригласить пользователя', callback_data: 'invite_user' },
          { text: '⚙️ Управление', callback_data: 'manage_invites' }
        ],
        [
          { text: '🗑️ Очистить историю', callback_data: 'clear_history' }
        ]
      ]
    },
    parse_mode: 'HTML'
  });
});

// Обработка ошибок
bot.catch((err, ctx) => {
  console.error('Bot error:', err);
  console.error('Error stack:', err.stack);
  console.error('Update:', JSON.stringify(ctx.update, null, 2));
  
  try {
    ctx.reply('❌ Произошла ошибка. Попробуйте начать заново с /start', {
      reply_markup: {
        inline_keyboard: [
          [{ text: '🚀 Начать заново', callback_data: 'cancel_operation' }]
        ]
      }
    });
  } catch (replyError) {
    console.error('Failed to send error message:', replyError);
  }
});

// Маршруты для веб-сервера
app.get('/', (req, res) => {
  res.json({
    status: 'Bot is running!',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString()
  });
});

// Webhook для Telegram (если используется)
app.use(bot.webhookCallback('/webhook'));

// Keep-alive для предотвращения sleep на Render
let keepAliveInterval;
if (process.env.RENDER) {
  keepAliveInterval = setInterval(() => {
    fetch(`http://localhost:${PORT}/health`)
      .catch(err => console.log('Keep-alive ping failed:', err.message));
  }, 300000); // Каждые 5 минут
}

// Запуск сервера
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`🤖 Bot is ready!`);
});

// Определяем режим работы (webhook для продакшена, polling для локальной разработки)
const isProduction = process.env.NODE_ENV === 'production' || process.env.RENDER;
const webhookDomain = process.env.WEBHOOK_DOMAIN; // Например: https://your-app.onrender.com

if (isProduction && webhookDomain) {
  // Webhook режим для Render
  console.log('🌐 Starting bot in WEBHOOK mode...');
  
  bot.telegram.setWebhook(`${webhookDomain}/webhook`).then(() => {
    console.log('✅ Webhook set successfully!');
    console.log(`📡 Webhook URL: ${webhookDomain}/webhook`);
  }).catch((err) => {
    console.error('❌ Failed to set webhook:', err);
  });
} else {
  // Polling режим для локальной разработки
  console.log('🔄 Starting bot in POLLING mode (local development)...');
  
  bot.launch({
    polling: {
      timeout: 30,
      limit: 100,
      allowedUpdates: ['message', 'callback_query']
    }
  }).then(() => {
    console.log('✅ Bot started successfully in polling mode!');
  }).catch(async (err) => {
    console.error('❌ Bot failed to start:', err);
    console.log('Attempting to restart bot in 5 seconds...');
    await bot.stop();
    setTimeout(() => {
      console.log('Restarting bot...');
      bot.launch({
        polling: {
          timeout: 30,
          limit: 100,
          allowedUpdates: ['message', 'callback_query']
        }
      });
    }, 5000);
  });
}

// Graceful shutdown
process.once('SIGINT', () => {
  console.log('Received SIGINT, stopping bot...');
  bot.stop('SIGINT');
  process.exit(0);
});

process.once('SIGTERM', () => {
  console.log('Received SIGTERM, stopping bot...');
  bot.stop('SIGTERM');
  process.exit(0);
});

// Обработка необработанных исключений
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  bot.stop();
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

