import { handleLead, badRequest, type Env } from './_shared';

export const onRequestPost = async (context: { request: Request; env: Env }) =>
  handleLead(context.request, context.env, 'offer');

export const onRequestGet = () => badRequest('Use POST to submit an lot.', 405);
