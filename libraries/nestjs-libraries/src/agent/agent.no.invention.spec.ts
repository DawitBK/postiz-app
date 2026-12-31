import 'reflect-metadata';
import { RunnableLambda } from '@langchain/core/runnables';
import { HumanMessage, ToolMessage } from '@langchain/core/messages';

const answers: any[] = [];
const asked: string[] = [];
jest.mock('@langchain/openai', () => ({
  ChatOpenAI: class {
    withStructuredOutput() {
      return RunnableLambda.from(async (prompt: any) => {
        asked.push(prompt.toString());
        return answers.shift();
      });
    }
  },
  DallEAPIWrapper: class {},
}));
jest.mock('@langchain/tavily', () => ({ TavilySearch: class {} }));
jest.mock('@langchain/langgraph', () => ({ StateGraph: class {}, START: 'start', END: 'end' }));
jest.mock('@langchain/langgraph/prebuilt', () => ({ ToolNode: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/media/media.service', () => ({ MediaService: class {} }));
jest.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({ UploadFactory: { createStorage: () => ({}) } }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/autopost/autopost.repository', () => ({ AutopostRepository: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/services/make.is', () => ({ makeId: () => 'id' }));
jest.mock('@gitroom/nestjs-libraries/temporal/temporal.search.attribute', () => ({ organizationId: 'organizationId' }));
jest.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));

import { AgentGraphService } from './agent.graph.service';
import { AutopostService } from '../database/prisma/autopost/autopost.service';

beforeEach(() => {
  answers.length = 0;
  asked.length = 0;
});

describe('the post generator', () => {
  const service = new AgentGraphService({} as any, {} as any);
  const state = (over: any = {}) =>
    ({
      messages: [new HumanMessage('A post about Lakeside Coffee')],
      fresearch: [new ToolMessage({ content: 'Lakeside Coffee (https://lakeside.example) roasts in Adama.', tool_call_id: '1' })],
      format: 'one_short',
      tone: 'company',
      popularPosts: [{ hook: 'Samuel won 3 awards', content: '' }],
      ...over,
    } as any);

  it('takes out what neither the request nor the research says, and an address nobody gave', async () => {
    answers.push({ content: { content: 'Lakeside Coffee roasts in Adama.\nFounded by Samuel Girma in 1998.', website: 'https://www.lakeside-coffee.example' } });
    expect((await service.generateContent(state())).content).toEqual({ content: 'Lakeside Coffee roasts in Adama.', website: undefined });
    expect(asked[0]).toContain('Never add or complete a name');
    answers.push({ content: [{ content: 'Lakeside Coffee is here.', website: 'https://lakeside.example/' }, { content: 'Samuel is in Paris.' }] });
    expect((await service.generateContent(state({ format: 'thread_short' }))).content).toEqual([{ content: 'Lakeside Coffee is here.', website: 'https://lakeside.example/' }]);
  });

  it('says that it has too little to write from, instead of filling the gap', async () => {
    answers.push({ content: { content: 'Samuel Girma won 3 awards in Paris.' } });
    await expect(service.generateContent(state({ fresearch: [] }))).rejects.toThrow('There is not enough information to write this post');
  });

  it('takes no fact from the example hooks', async () => {
    answers.push({ hook: 'Samuel won 3 awards.\nHow does Lakeside Coffee roast?' });
    expect((await service.generateHook(state())).hook).toBe('How does Lakeside Coffee roast?');
  });
});

describe('autopost', () => {
  const service = new AutopostService({} as any, {} as any, {} as any, {} as any);
  const entry = '<p>Lakeside Coffee opens in Adama. It roasts there too.</p>';
  const run = async (written: string) => {
    answers.push({ socialMediaPostContent: written });
    return (await service.generateDescription({ body: { generateContent: true }, load: { description: entry, url: 'https://lakeside.example' } } as any)).description;
  };

  it('says only what the feed entry says', async () => {
    expect(await run('Lakeside Coffee opens in Adama! ☕\nLed by Samuel Girma.')).toBe('Lakeside Coffee opens in Adama! ☕');
  });

  it("uses the entry's own words when nothing else is left", async () => {
    expect(await run('Samuel Girma opens in Paris.')).toBe('Lakeside Coffee opens in Adama. It roasts there too.');
  });
});
