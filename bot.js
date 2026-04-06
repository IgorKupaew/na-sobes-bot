import 'dotenv/config'
import { Telegraf, Markup, session } from 'telegraf'
import { createLead, createEvent, upsertSession, getSession, deleteSession } from './api.js'

const bot = new Telegraf(process.env.BOT_TOKEN)

const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID
const BOT_USERNAME = process.env.BOT_USERNAME

console.log(bot, ADMIN_CHAT_ID, BOT_USERNAME)

const STEPS = {
  LEVEL: 'level',
  PACKAGE: 'package',
  RESUME: 'resume',
  CONTACT_METHOD: 'contact_method',
  CONTACT_VALUE: 'contact_value',
  DONE: 'done'
}

const PACKAGE_LABELS = {
  fast_packaging: 'Быстрая упаковка резюме',
  support: 'Упаковка и сопровождение',
  turnkey: 'Собеседования под ключ'
}

const LEVEL_LABELS = {
  junior: 'Junior',
  middle: 'Middle',
  senior: 'Senior'
}

bot.use(session())

function startKeyboard() {
  return Markup.inlineKeyboard([[Markup.button.callback('Начать', 'start_flow')]])
}

function levelKeyboard() {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('Junior', 'level:junior'),
      Markup.button.callback('Middle', 'level:middle'),
      Markup.button.callback('Senior', 'level:senior')
    ]
  ])
}

function packageKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('Быстрая упаковка резюме', 'package:fast_packaging')],
    [Markup.button.callback('Упаковка и сопровождение', 'package:support')],
    [Markup.button.callback('Собеседования под ключ', 'package:turnkey')]
  ])
}

function resumeKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('Да, есть', 'resume:yes'), Markup.button.callback('Нет, нужно помочь', 'resume:no')]
  ])
}

function contactMethodKeyboard() {
  return Markup.keyboard([
    [{ text: 'Отправить телефон', request_contact: true }],
    [{ text: 'Оставить Telegram' }]
  ]).resize()
}

function removeKeyboard() {
  return Markup.removeKeyboard()
}

function escapeHtml(value = '') {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

async function logEvent(ctx, type, payload = {}) {
  try {
    await createEvent({
      type,
      payload,
      telegramId: ctx.from?.id,
      createdAt: new Date().toISOString()
    })
  } catch (error) {
    console.error('logEvent error:', error.message)
  }
}

function parseSource(text) {
  const parts = text.trim().split(/\s+/)
  if (parts.length < 2) return 'direct'
  return parts.slice(1).join('_')
}

async function askLevel(ctx) {
  await ctx.reply('Какой у тебя уровень?', levelKeyboard())
}

async function askPackage(ctx) {
  await ctx.reply('Что тебе сейчас ближе?', packageKeyboard())
}

async function askResume(ctx) {
  await ctx.reply('У тебя уже есть готовое резюме?', resumeKeyboard())
}

async function askContactMethod(ctx) {
  await ctx.reply('Как удобнее связаться с тобой?', contactMethodKeyboard())
}

async function askTelegramUsername(ctx) {
  await ctx.reply('Отправь свой Telegram в формате @username', removeKeyboard())
}

function getLeadFromSession(ctx, sessionData) {
  return {
    createdAt: new Date().toISOString(),
    source: sessionData.source || 'direct',
    telegramId: ctx.from.id,
    username: ctx.from.username || null,
    firstName: ctx.from.first_name || null,
    lastName: ctx.from.last_name || null,
    level: sessionData.level || null,
    package: sessionData.package || null,
    hasResume: sessionData.hasResume ?? null,
    contactType: sessionData.contactType || null,
    contactValue: sessionData.contactValue || null,
    status: 'new'
  }
}

function buildAdminMessage(lead) {
  return [
    'Новая заявка',
    '',
    `Уровень: ${LEVEL_LABELS[lead.level] || '-'}`,
    `Пакет: ${PACKAGE_LABELS[lead.package] || '-'}`,
    `Резюме: ${lead.hasResume ? 'Есть' : 'Нет / нужна помощь'}`,
    `Контакт: ${lead.contactType === 'phone' ? 'Телефон' : 'Telegram'}`,
    `Значение: ${lead.contactValue || '-'}`,
    `Источник: ${lead.source || '-'}`,
    `Username: ${lead.username ? `@${lead.username}` : '-'}`,
    `Имя: ${lead.firstName || '-'}`
  ].join('\n')
}

async function finalizeLead(ctx) {
  const sessionData = await getSession(ctx.from.id)

  if (!sessionData) {
    await ctx.reply('Сессия не найдена. Нажми /start и начни заново.')
    return
  }

  const lead = getLeadFromSession(ctx, sessionData)
  const savedLead = await createLead(lead)

  await logEvent(ctx, 'lead_created', { leadId: savedLead.id })

  if (ADMIN_CHAT_ID) {
    try {
      await ctx.telegram.sendMessage(ADMIN_CHAT_ID, buildAdminMessage(lead))
    } catch (error) {
      console.error('send admin message error:', error.message)
    }
  }

  await ctx.reply(
    [
      'Спасибо. Мы получили заявку.',
      '',
      `Уровень: ${LEVEL_LABELS[lead.level] || '-'}`,
      `Пакет: ${PACKAGE_LABELS[lead.package] || '-'}`,
      `Резюме: ${lead.hasResume ? 'Есть' : 'Нет / нужна помощь'}`,
      `Контакт: ${lead.contactValue || '-'}`,
      '',
      'Скоро свяжемся с тобой.'
    ].join('\n'),
    removeKeyboard()
  )

  await deleteSession(sessionData.id)
}

bot.start(async (ctx) => {
  const source = parseSource(ctx.message.text)

  await upsertSession(ctx.from.id, {
    step: null,
    source,
    level: null,
    package: null,
    hasResume: null,
    contactType: null,
    contactValue: null
  })

  await logEvent(ctx, 'start', { source })

  const deepLink = BOT_USERNAME
    ? `https://t.me/${BOT_USERNAME}?start=landing_ad1`
    : 'Добавь username бота в .env для deep link'

  await ctx.reply(
    [
      'Привет. Помогу подобрать формат, с которым ты сможешь быстрее выйти на собеседования.',
      'Ответь на 4 коротких вопроса.',
      ''
    ].join('\n'),
    startKeyboard()
  )
})

bot.action('start_flow', async (ctx) => {
  await ctx.answerCbQuery()

  await upsertSession(ctx.from.id, {
    step: STEPS.LEVEL
  })

  await askLevel(ctx)
})

bot.action(/level:(.+)/, async (ctx) => {
  await ctx.answerCbQuery()

  const level = ctx.match[1]

  await upsertSession(ctx.from.id, {
    level,
    step: STEPS.PACKAGE
  })

  await logEvent(ctx, 'level_selected', { level })

  await ctx.reply(`Выбрано: ${LEVEL_LABELS[level]}`)
  await askPackage(ctx)
})

bot.action(/package:(.+)/, async (ctx) => {
  await ctx.answerCbQuery()

  const selectedPackage = ctx.match[1]

  await upsertSession(ctx.from.id, {
    package: selectedPackage,
    step: STEPS.RESUME
  })

  await logEvent(ctx, 'package_selected', { package: selectedPackage })

  await ctx.reply(`Выбрано: ${PACKAGE_LABELS[selectedPackage]}`)
  await askResume(ctx)
})

bot.action(/resume:(yes|no)/, async (ctx) => {
  await ctx.answerCbQuery()

  const hasResume = ctx.match[1] === 'yes'

  await upsertSession(ctx.from.id, {
    hasResume,
    step: STEPS.CONTACT_METHOD
  })

  await logEvent(ctx, 'resume_selected', { hasResume })

  await ctx.reply(`Резюме: ${hasResume ? 'Да, есть' : 'Нет, нужно помочь'}`)
  await askContactMethod(ctx)
})

bot.on('contact', async (ctx) => {
  const currentSession = await getSession(ctx.from.id)
  if (!currentSession || currentSession.step !== STEPS.CONTACT_METHOD) return

  const phone = ctx.message.contact.phone_number

  await upsertSession(ctx.from.id, {
    contactType: 'phone',
    contactValue: phone,
    step: STEPS.DONE
  })

  await logEvent(ctx, 'contact_received', { contactType: 'phone' })

  await finalizeLead(ctx)
})

bot.hears('Оставить Telegram', async (ctx) => {
  const currentSession = await getSession(ctx.from.id)
  if (!currentSession || currentSession.step !== STEPS.CONTACT_METHOD) return

  await upsertSession(ctx.from.id, {
    contactType: 'telegram',
    step: STEPS.CONTACT_VALUE
  })

  await logEvent(ctx, 'contact_method_selected', { contactType: 'telegram' })

  await askTelegramUsername(ctx)
})

bot.on('text', async (ctx, next) => {
  const text = ctx.message.text

  if (text.startsWith('/start')) return next()

  const currentSession = await getSession(ctx.from.id)
  if (!currentSession) return next()

  if (currentSession.step === STEPS.CONTACT_VALUE) {
    const value = text.trim()

    const valid = /^@[A-Za-z0-9_]{5,32}$/.test(value) || /^[A-Za-z0-9_]{5,32}$/.test(value)

    if (!valid) {
      await ctx.reply('Пришли Telegram в формате @username')
      return
    }

    const normalized = value.startsWith('@') ? value : `@${value}`

    await upsertSession(ctx.from.id, {
      contactValue: normalized,
      step: STEPS.DONE
    })

    await logEvent(ctx, 'contact_received', {
      contactType: 'telegram'
    })

    await finalizeLead(ctx)
    return
  }

  return next()
})

bot.command('reset', async (ctx) => {
  const currentSession = await getSession(ctx.from.id)

  if (currentSession) {
    await deleteSession(currentSession.id)
  }

  await ctx.reply('Сессия сброшена. Нажми /start')
})

bot.catch((error) => {
  console.error('Bot error:', error)
})

bot.launch().then(() => {
  console.log('Bot started with long polling')
})

process.once('SIGINT', () => bot.stop('SIGINT'))
process.once('SIGTERM', () => bot.stop('SIGTERM'))
