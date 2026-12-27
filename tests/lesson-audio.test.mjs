import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {ALL_LESSONS, PREREQS_CATALOG} from '../src/data/curriculum.ts'

test('all 60 lesson decks have bundled Mandarin audio for every target',()=>{
  const decks=ALL_LESSONS.map(l=>l.hanzi)
  for(let b=1;b<=4;b++)for(let n=1;n<=12;n++)
    decks.push(PREREQS_CATALOG.filter(x=>x.book===b&&x.lesson===n))
  assert.equal(decks.length,60)
  for(const deck of decks){
    assert.ok(deck.length)
    for(const {char} of deck){
      const bytes=readFileSync(new URL('../public/mandarin/'+char.codePointAt(0)+'.mp3',import.meta.url))
      assert.ok(bytes.length>1000,char)
      assert.equal(bytes.toString('ascii',0,3),'ID3',char)
    }
  }
})
