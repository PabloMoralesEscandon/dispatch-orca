import { assert, test } from 'orca/testing'
import { findBinding, parseBindings, slugFromCanonicalKey, withBinding } from './bindings.ts'

const HOME = '/Users/me'
const DISPATCH = {
  id: '88c0852c-e7da-487b-a48d-214731e97176',
  slug: 'PabloMoralesEscandon/Dispatch',
  canonicalKey: 'github.com/PabloMoralesEscandon/Dispatch'
}

test('parses one binding per line, expanding ~ and skipping comments', () => {
  const { bindings, problems } = parseBindings(
    ['# repo = board', '', 'PabloMoralesEscandon/Dispatch = ~/orca/board', '  2095c085 =/abs/dir/  ', 'x = a=b'].join('\n'),
    HOME
  )
  assert.deepEqual(problems, [{ line: 5, text: 'x = a=b', reason: 'the directory must be absolute or start with ~' }])
  assert.deepEqual(bindings, [
    { key: 'PabloMoralesEscandon/Dispatch', dir: '/Users/me/orca/board', line: 3 },
    { key: '2095c085', dir: '/abs/dir/', line: 4 }
  ])
})

test('reports lines it cannot use', () => {
  const { problems } = parseBindings('just-a-repo\n= /dir\nrepo =\nrepo = relative/dir', HOME)
  assert.deepEqual(
    problems.map((p) => [p.line, p.reason]),
    [
      [1, 'expected <repo> = <directory>'],
      [2, 'missing the repo before ='],
      [3, 'missing the directory after ='],
      [4, 'the directory must be absolute or start with ~']
    ]
  )
})

test('a binding names a repo by id, owner/repo (any case) or host/owner/repo', () => {
  for (const key of [DISPATCH.id, 'pablomoralesescandon/dispatch', 'github.com/PabloMoralesEscandon/Dispatch.git']) {
    const { bindings } = parseBindings(`other/repo = /x\n${key} = /board`, HOME)
    assert.equal(findBinding(bindings, DISPATCH)?.dir, '/board', key)
  }
  const { bindings } = parseBindings('88c0852c = /board\nPabloMoralesEscandon/herald = /h', HOME)
  assert.equal(findBinding(bindings, DISPATCH), null, 'a partial id does not match')
  assert.equal(findBinding(bindings, { id: 'local-only', slug: null, canonicalKey: null }), null)
})

test('withBinding replaces the repo line in place or appends one, keeping the rest', () => {
  const text = '# my boards\nPabloMoralesEscandon/Dispatch = /old\nother/repo = /o\n\n'
  assert.equal(
    withBinding(text, DISPATCH, DISPATCH.slug, '/new', HOME),
    '# my boards\nPabloMoralesEscandon/Dispatch = /new\nother/repo = /o\n\n'
  )
  assert.equal(
    withBinding('other/repo = /o\n\n', DISPATCH, DISPATCH.slug, '/new', HOME),
    'other/repo = /o\nPabloMoralesEscandon/Dispatch = /new'
  )
  assert.equal(withBinding('', DISPATCH, DISPATCH.id, '/b', HOME), `${DISPATCH.id} = /b`)
})

test('owner/repo comes from Orca\'s canonical remote key', () => {
  assert.equal(slugFromCanonicalKey('github.com/PabloMoralesEscandon/Dispatch'), 'PabloMoralesEscandon/Dispatch')
  assert.equal(slugFromCanonicalKey('gitlab.example.com/group/sub/repo'), 'sub/repo')
  assert.equal(slugFromCanonicalKey('repo'), null)
  assert.equal(slugFromCanonicalKey(null), null)
})
