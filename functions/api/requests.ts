import { handleLead, badRequest, type Env } from './_shared';

export const onRequestPost = async (context: { request: Request; env: Env }) =>
  handleLead(context.request, context.env, 'request');

export const onRequestGet = () => badRequest('Use POST to submit a brief.', 405);
