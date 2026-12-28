import { PrismaService } from './prisma.service';
import { toWellFormedDeep } from './well.formed';

// Stands in for the database layer: runs the registered middleware, then refuses a lone surrogate as Prisma's query engine does.
jest.mock('@prisma/client', () => ({
  PrismaClient: class {
    middleware: any[] = [];
    $use(fn: any) {
      this.middleware.push(fn);
    }
    query(params: any) {
      const engine = async (p: any) => {
        if (/\ud[89a-f][0-9a-f]{2}/i.test(JSON.stringify(p.args))) {
          throw new Error('surrogate in hex escape');
        }
        return p.args;
      };
      return this.middleware.reduceRight(
        (next, fn) => (p: any) => fn(p, next),
        engine
      )(params);
    }
  },
}));

const save = (data: unknown) =>
  (new PrismaService() as any).query({
    model: 'Post',
    action: 'create',
    args: { data },
  });

describe('text with half of a two-part character', () => {
  it('saves a post whose text holds a broken character', async () => {
    const publishDate = new Date('2027-01-04T06:00:00Z');
    await expect(
      save({
        content: '<p>hello \udc00 world \ud83d</p>',
        publishDate,
        tags: ['a\udfff', 'b'],
      })
    ).resolves.toEqual({
      data: {
        content: '<p>hello � world �</p>',
        publishDate,
        tags: ['a�', 'b'],
      },
    });
  });

  it('leaves whole characters and untouched values exactly as they were', () => {
    class Marker {
      kind = 'DbNull';
    }
    const args = {
      content: 'ቡና ☕ 😀',
      at: new Date(),
      bytes: Buffer.from('x'),
      marker: new Marker(),
      nothing: null as null,
    };
    expect(toWellFormedDeep(args)).toBe(args);
  });
});
