import { Router } from 'express'
import {
  handleAsk,
  handleDeleteSession,
  handleGetSession,
  handleListSessions,
} from './ai.controller.js'

export const aiRouter = Router()

aiRouter.post('/ask', handleAsk)
aiRouter.get('/qa/sessions', handleListSessions)
aiRouter.get('/qa/sessions/:id', handleGetSession)
aiRouter.delete('/qa/sessions/:id', handleDeleteSession)
