const answers: any[] = [];
const asked: any[] = [];
const answer = async (request: any) => {
  asked.push(request);
  return answers.shift();
};
jest.mock('openai', () => ({
  __esModule: true,
  default: class {
    chat = { completions: { parse: answer, create: answer } };
  },
}));
jest.mock('openai/helpers/zod', () => ({ zodResponseFormat: () => ({}) }));

import { OpenaiService } from './openai.service';

const parsed = (value: any) => ({ choices: [{ message: { parsed: value } }] });
const service = new OpenaiService();

beforeEach(() => {
  answers.length = 0;
  asked.length = 0;
});

describe('texts a model writes for posts', () => {
  const segments = ['We started with two machines.', 'Lemlem taught us to roast.', 'Now we sell in Adama.'].map((text, i) => ({
    start: i * 10,
    end: i * 10 + 10,
    text,
  }));

  it('a clip gets a title and a post about what is said in it', async () => {
    answers.push(
      parsed({
        clips: [
          { from: 0, to: 1, title: 'How Lemlem taught us to roast', content: 'It began with two machines. Lemlem Asfaw taught us.' },
          { from: 2, to: 2, title: 'Selling in Paris', content: 'Now in Paris!' },
        ],
      })
    );
    const clips = await service.pickClips('Our roastery', 'en', segments, 2);
    expect(clips[0]).toMatchObject({ title: 'How Lemlem taught us to roast', content: 'It began with two machines.' });
    expect(clips[1]).toMatchObject({ title: 'Our roastery', content: 'Now we sell in Adama.' });
    expect(asked[0].messages[0].content).toContain('Never add or complete a name');
  });

  it('a suggested post with a fact the text does not hold is not offered', async () => {
    const reply = (post: string) => ({ choices: [{ message: { content: JSON.stringify([{ post }]) } }] });
    answers.push(reply('Lakeside Coffee opens in Adama.'), reply('Lakeside Coffee opens in Adama with 90 people.'));
    expect(await service.generatePosts('Lakeside Coffee opens a roastery in Adama.')).toEqual([[{ post: 'Lakeside Coffee opens in Adama.' }]]);
  });

  it('a thread that was cut with other words is cut here instead', async () => {
    const text = 'We opened a roastery. Come and see it.';
    answers.push(parsed({ posts: ['We opened a great roastery.', 'Come and see it.'] }));
    expect(await service.separatePosts(text, 25)).toEqual({ posts: ['We opened a roastery.', 'Come and see it.'] });
    answers.push(parsed({ posts: ['We opened a roastery.', 'Come and see it.'] }));
    expect(await service.separatePosts(text, 25)).toEqual({ posts: ['We opened a roastery.', 'Come and see it.'] });
  });
});
