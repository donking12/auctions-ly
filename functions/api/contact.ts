import { handleLead, badRequest, type Env } from './_shared';

export const onRequestPost = async (context: { request: Request; env: Env }) =>
  handleLead(context.request, context.env, 'contact');

export const onRequestGet = () => badRequest('Use POST to send a message.', 405);
