"""python3 -m unittest discover -s fisiotube/conteudo20/render -p 'test_*.py'"""
import json, os, subprocess, sys, tempfile, unittest

sys.path.insert(0, os.path.dirname(__file__))
from gate import check_roteiro, check_storyboard, check_viagem  # noqa: E402

OK = {'publishingEnabled': False, 'scientificReviewRequired': True, 'references': [{'pmid': '123'}]}


class GateTest(unittest.TestCase):
    def test_roteiro_ok(self):
        doc = {**OK, 'cenas': [{'id': 'c1', 'tipo': 'prova', 'fonte': 'PMID 123', 'revisado': True}]}
        self.assertEqual(check_roteiro(doc), [])

    def test_roteiro_blocks_unreviewed_and_unsourced(self):
        doc = {**OK, 'cenas': [{'id': 'c1', 'tipo': 'prova', 'fonte': 'PMID 999'}]}
        errors = check_roteiro(doc)
        self.assertTrue(any('pending human review' in e for e in errors))
        self.assertTrue(any('PMID listed' in e for e in errors))

    def test_publishing_must_stay_off(self):
        doc = {**OK, 'publishingEnabled': True, 'cenas': [{'id': 'c1', 'revisado': True}]}
        self.assertIn('publishingEnabled must be false', check_storyboard(doc))

    def test_storyboard_claims_need_sources(self):
        doc = {**OK, 'cenas': [{'id': 'c1', 'revisado': True, 'claims': [{'text': 'x', 'pmids': []}]}]}
        self.assertTrue(check_storyboard(doc))

    def test_viagem_blocks_paid_generation_and_unsourced_claims(self):
        base = {**OK, 'formato': 'viagem', 'paidGenerationEnabled': False}
        ok = {**base, 'cenas': [{'id': 'T1', 'revisado': True, 'claims': [{'text': 'x', 'pmids': ['123']},
                                                                         {'text': 'y', 'fonte_oficial': {'titulo': 'Anvisa'}}]}]}
        self.assertEqual(check_viagem(ok), [])
        bad = {**base, 'paidGenerationEnabled': True, 'cenas': [{'id': 'T1', 'claims': [{'text': 'z', 'pmids': ['9']}]}]}
        errors = check_viagem(bad)
        self.assertIn('paidGenerationEnabled must be false', errors)
        self.assertTrue(any('pending human review' in e for e in errors))
        self.assertTrue(any('traceable source' in e for e in errors))

    def test_enforce_exits_with_error(self):
        here = os.path.dirname(os.path.abspath(__file__))
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, 'roteiro.json'), 'w', encoding='utf-8') as f:
                json.dump({**OK, 'cenas': [{'id': 'c1', 'tipo': 'kinetic', 'dur': 2}]}, f)
            r = subprocess.run([sys.executable, '-c', 'import sys; sys.argv=["render_v2.py","roteiro.json"]; '
                                'sys.path.insert(0, %r); from gate import enforce; enforce("roteiro.json","roteiro")' % here],
                               cwd=d, capture_output=True, text=True)
            self.assertNotEqual(r.returncode, 0)
            self.assertIn('Render bloqueado', r.stderr)



class SeloTest(unittest.TestCase):
    def test_matches_js_labels(self):
        from evidencia import selo_cena
        refs = [{'pmid': '1', 'design': 'ecr', 'year': 2021}, {'pmid': '2', 'design': 'metanalise', 'year': 2024}]
        self.assertEqual(selo_cena({'fonte': 'PMID 1; PMID 2'}, refs), ('A', 'EVIDÊNCIA FORTE · METANÁLISE 2024'))
        self.assertEqual(selo_cena({'fonte': 'PMID 1', 'nivel': 'C'}, refs), ('C', 'EVIDÊNCIA LIMITADA'))
        self.assertEqual(selo_cena({'fonte': 'PMID 9'}, refs), (None, None))
        self.assertEqual(selo_cena({'fonte': 'PMID 1'}, [{'pmid': '1', 'design': 'ecr', 'nivel': 'D'}])[0], 'D')



class DadosTest(unittest.TestCase):
    def test_dados_needs_pmid(self):
        doc = {**OK, 'cenas': [{'id': 'd', 'tipo': 'dados', 'fonte': 'sem fonte', 'revisado': True}]}
        self.assertTrue(any('dados without a PMID' in e for e in check_roteiro(doc)))

    def test_tokens_shared_with_html(self):
        here = os.path.dirname(os.path.abspath(__file__))
        tokens = json.load(open(os.path.join(here, '..', '..', 'design', 'tokens.json'), encoding='utf-8'))
        self.assertEqual(tokens['cor']['acento'], '#D9773A')
        self.assertEqual(sorted(tokens['nivel']), ['A', 'B', 'C', 'D'])


if __name__ == '__main__':
    unittest.main()
