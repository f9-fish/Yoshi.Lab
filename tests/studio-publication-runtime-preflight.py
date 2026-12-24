from contextlib import ExitStack, redirect_stdout
from datetime import datetime, timezone
import hashlib
import importlib.util
import io
import json
import tempfile
from pathlib import Path
import unittest
from unittest.mock import Mock, patch
import zipfile

spec = importlib.util.spec_from_file_location('preflight',
    Path(__file__).resolve().parents[1] / 'scripts' / 'studio-publication-runtime-preflight.py')
preflight = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preflight)


def zip_bytes(files):
    result = io.BytesIO()
    with zipfile.ZipFile(result, 'w') as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    return result.getvalue()


class PublicationPreflight(unittest.TestCase):
    def setUp(self):
        self.before = {name: b'old' for name in preflight.question.FILES}
        self.after = {**self.before, 'index.js':b'with #108'}
        self.archive = zip_bytes({**self.before, 'untouched':b'archive member'})

    def test_issue251_accepts_only_the_reviewed_sheet_runtime(self):
        release = preflight.ISSUE251
        self.assertEqual(release.before, preflight.ISSUE244.after)
        preflight.verify_staged_main(release.after, release)
        preflight.verify_staged_main(release.after, preflight.ISSUE244)
        files = (*preflight.question.FILES, *release.common)
        previous = preflight.runtime.source_at(release.before, files)
        reviewed = preflight.runtime.source_at(release.after, files)
        baseline, changes, planned = preflight.plan_update(zip_bytes(previous), previous, reviewed, release)
        self.assertEqual(baseline, 'pre-issue251')
        self.assertEqual(sorted(changes), ['question-master.cjs', 'sheet-republish.cjs'])
        self.assertEqual(preflight.runtime.zip_contents(planned), reviewed)
        with self.assertRaises(preflight.studio.Stop):
            preflight.plan_update(zip_bytes({**previous, 'index.js':b'unknown'}), previous, reviewed, release)

    def test_issue244_preserves_the_reviewed_runtime_baseline(self):
        release = preflight.ISSUE244
        self.assertEqual(release.before, preflight.ISSUE235.after)
        preflight.verify_staged_main(release.after, release)
        files = (*preflight.question.FILES, *release.common)
        previous = preflight.runtime.source_at(release.before, files)
        reviewed = preflight.runtime.source_at(release.after, files)
        baseline, changes, _ = preflight.plan_update(zip_bytes(previous), previous, reviewed, release)
        self.assertEqual(baseline, 'pre-issue244')
        self.assertEqual(sorted(changes), ['question-master.cjs', 'sheet-republish.cjs', 'studio-core.cjs'])

    def test_issue235_updates_only_the_english_open_qa_prompt_module(self):
        release = preflight.ISSUE235
        self.assertEqual(release.before, preflight.ISSUE227.after)
        preflight.verify_staged_main(release.after, release)
        files = (*preflight.question.FILES, *release.common)
        previous = preflight.runtime.source_at(release.before, files)
        reviewed = preflight.runtime.source_at(release.after, files)
        archive = zip_bytes({**previous, 'archive-member': b'preserve'})
        baseline, changes, planned = preflight.plan_update(archive, previous, reviewed, release)
        self.assertEqual((baseline, changes), ('pre-issue235', ['studio-core.cjs']))
        self.assertEqual(preflight.runtime.zip_contents(planned), {**reviewed, 'archive-member': b'preserve'})

    def test_only_index_is_patched_and_repeated_check_is_noop(self):
        baseline, files, planned = preflight.plan_update(self.archive,self.before,self.after)
        self.assertEqual((baseline,files),('pre-pr108',['index.js']))
        self.assertEqual(preflight.runtime.zip_contents(planned),{**self.after,'untouched':b'archive member'})
        self.assertEqual(preflight.plan_update(planned,self.before,self.after),('pr108',[],planned))
        with self.assertRaises(preflight.studio.Stop):
            preflight.plan_update(self.archive,self.before,{**self.after,'package.json':b'new'})
        with self.assertRaises(preflight.studio.Stop):
            preflight.plan_update(zip_bytes({**self.before,'index.js':b'unknown'}),self.before,self.after)

    def test_rollback_restores_original_bytes_and_rejects_drift(self):
        _,_,planned = preflight.plan_update(self.archive,self.before,self.after)
        configuration = {'connections':'unchanged'}
        storage = {'bucket':'source','object':'source.zip','generation':'123'}
        receipt = {'source':storage,'archiveSha256':hashlib.sha256(self.archive).hexdigest(),
                   'installedHash':preflight.question.content_hash(planned),
                   'configurationHash':preflight.question.audit.digest(configuration)}
        client = Mock()
        with patch.object(preflight.studio,'source_archive',return_value=self.archive):
            self.assertEqual(preflight.restore_plan(client,receipt,planned,configuration,self.before,self.after),
                             self.archive)
            with self.assertRaises(preflight.studio.Stop):
                preflight.restore_plan(client,receipt,planned,{},self.before,self.after)
            with self.assertRaises(preflight.studio.Stop):
                preflight.restore_plan(client,receipt,self.archive,configuration,self.before,self.after)
        with patch.object(preflight.studio,'source_archive',return_value=planned):
            with self.assertRaises(preflight.studio.Stop):
                preflight.restore_plan(client,receipt,planned,configuration,self.before,self.after)

    def test_pr110_only_three_known_runtime_files_are_updated(self):
        release = preflight.PR110
        previous = preflight.runtime.source_at(release.before,preflight.question.FILES)
        target = preflight.runtime.source_at(release.after,preflight.question.FILES)
        archive = zip_bytes({**previous,'untouched':b'extra'})
        baseline, changes, planned = preflight.plan_update(archive,previous,target,release)
        self.assertEqual(baseline,'pre-pr110')
        self.assertEqual(set(changes),{'index.js','question-master.cjs','studio-core.cjs'})
        self.assertEqual(preflight.runtime.zip_contents(planned),{**target,'untouched':b'extra'})
        self.assertEqual(preflight.plan_update(planned,previous,target,release)[:2],('pr110',[]))
        with self.assertRaises(preflight.studio.Stop):
            preflight.plan_update(archive,previous,{**target,'package-lock.json':b'changed'},release)

    def test_pr113_accepts_pr110_source_and_rolls_back_exact_archive(self):
        release = preflight.PR113
        previous = preflight.runtime.source_at(release.before,preflight.question.FILES)
        target = preflight.runtime.source_at(release.after,preflight.question.FILES)
        self.assertEqual(previous,preflight.runtime.source_at(preflight.PR110.after,preflight.question.FILES))
        archive = zip_bytes({**previous,'untouched':b'extra'})
        baseline, changes, planned = preflight.plan_update(archive,previous,target,release)
        self.assertEqual((baseline,changes),('pre-pr113',['index.js']))
        self.assertEqual(preflight.runtime.zip_contents(planned),{**target,'untouched':b'extra'})
        self.assertEqual(preflight.plan_update(planned,previous,target,release),('pr113',[],planned))
        with self.assertRaises(preflight.studio.Stop):
            preflight.plan_update(zip_bytes({**previous,'question-master.cjs':b'drift'}),previous,target,release)
        projection = {'connections':'unchanged'}
        receipt = {'source':{'generation':'123'},'archiveSha256':hashlib.sha256(archive).hexdigest(),
                   'installedHash':preflight.question.content_hash(planned),
                   'configurationHash':preflight.question.audit.digest(projection)}
        with patch.object(preflight.studio,'source_archive',return_value=archive):
            self.assertEqual(preflight.restore_plan(Mock(),receipt,planned,projection,previous,target,release),archive)

    def test_issue122_allows_only_three_reviewed_runtime_files(self):
        release = preflight.ISSUE122
        files = (*preflight.question.FILES, *release.common)
        previous = preflight.runtime.source_at(release.before, files)
        target = {**previous, **{name: b'reviewed' for name in release.files}}
        archive = zip_bytes({**previous, 'untouched': b'extra'})
        baseline, changes, planned = preflight.plan_update(archive, previous, target, release)
        self.assertEqual(baseline, 'pre-issue122')
        self.assertEqual(set(changes), {'index.js', 'question-master.cjs', 'studio-core.cjs'})
        self.assertEqual(preflight.runtime.zip_contents(planned), {**target, 'untouched': b'extra'})
        self.assertEqual(preflight.plan_update(planned, previous, target, release), ('issue122', [], planned))
        with self.assertRaises(preflight.studio.Stop):
            preflight.plan_update(archive, previous, {**target, 'generation-quota.cjs': b'drift'}, release)

    def test_issue124_only_overlays_the_two_reviewed_runtime_modules(self):
        release = preflight.ISSUE124
        files = (*preflight.question.FILES, *release.common)
        previous = preflight.runtime.source_at(release.before, files)
        target = {**previous, **{name: b'phase two' for name in release.files}}
        archive = zip_bytes({**previous, 'untouched': b'extra'})
        baseline, changes, planned = preflight.plan_update(archive, previous, target, release)
        self.assertEqual((baseline, set(changes)), ('pre-issue124', {'index.js', 'question-master.cjs'}))
        self.assertEqual(preflight.runtime.zip_contents(planned), {**target, 'untouched': b'extra'})
        self.assertEqual(preflight.plan_update(planned, previous, target, release), ('issue124', [], planned))
        with self.assertRaises(preflight.studio.Stop):
            preflight.plan_update(archive, previous, {**target, 'studio-core.cjs': b'drift'}, release)

    def test_staged_main_rejects_missing_merge_and_unreviewed_runtime_tree(self):
        p = preflight
        p.verify_staged_main(p.PHASE2_MERGE)
        with self.assertRaisesRegex(p.studio.Stop, '#125'):
            p.verify_staged_main(p.PHASE1_MERGE)
        main = p.studio.command('git','rev-parse','origin/main').decode().strip()
        tree = p.runtime_tree
        with patch.object(p,'runtime_tree',side_effect=lambda ref:
                {**tree(ref), b'unreviewed.cjs': b'unreviewed blob'} if ref==main else tree(ref)):
            with self.assertRaisesRegex(p.studio.Stop, 'レビュー済みPhase 2'):
                p.verify_staged_main(main)

    def test_issue128_requires_pr129_and_its_exact_runtime_tree(self):
        p = preflight
        p.verify_staged_main(p.ISSUE128_MERGE,p.ISSUE128)
        with self.assertRaisesRegex(p.studio.Stop, '#129'):
            p.verify_staged_main(p.PHASE2_MERGE,p.ISSUE128)
        main = p.studio.command('git','rev-parse','origin/main').decode().strip()
        tree = p.runtime_tree
        with patch.object(p,'runtime_tree',side_effect=lambda ref:
                {**tree(ref), b'studio-core.cjs':b'unknown'} if ref==main else tree(ref)):
            with self.assertRaisesRegex(p.studio.Stop, 'レビュー済みPR #129'):
                p.verify_staged_main(main,p.ISSUE128)

    def test_issue134_requires_reviewed_source_on_main_and_changes_two_modules(self):
        p = preflight
        release = p.ISSUE134
        with self.assertRaisesRegex(p.studio.Stop,'固定ソースがmain'):
            p.verify_staged_main(p.ISSUE128_MERGE,release)
        p.verify_staged_main(release.after,release)
        files = (*p.question.FILES,*release.common)
        before = p.runtime.source_at(release.before,files)
        after = p.runtime.source_at(release.after,files)
        baseline, changes, planned = p.plan_update(zip_bytes(before),before,after,release)
        self.assertEqual(baseline,'pre-issue134')
        self.assertEqual(set(changes),{'index.js','studio-core.cjs'})
        self.assertEqual(p.runtime.zip_contents(planned),after)
        with self.assertRaises(p.studio.Stop):
            p.plan_update(zip_bytes({**before,'question-master.cjs':b'unknown'}),before,after,release)

    def test_issue136_accepts_only_issue134_runtime_and_pinned_main(self):
        p = preflight
        release = p.ISSUE136
        with self.assertRaisesRegex(p.studio.Stop,'#136'):
            p.verify_staged_main(p.ISSUE134.after,release)
        p.verify_staged_main(release.after,release)
        files = (*p.question.FILES,*release.common)
        before = p.runtime.source_at(release.before,files)
        after = p.runtime.source_at(release.after,files)
        baseline, changes, planned = p.plan_update(zip_bytes(before),before,after,release)
        self.assertEqual(baseline,'pre-issue136')
        self.assertEqual(set(changes),{'index.js','studio-core.cjs'})
        self.assertEqual(p.runtime.zip_contents(planned),after)
        with self.assertRaises(p.studio.Stop):
            p.plan_update(zip_bytes(p.runtime.source_at(p.ISSUE128.after,files)),before,after,release)

    def test_manual_rollout_pins_api_and_addon_and_only_overlays_four_runtime_files(self):
        p = preflight
        release = p.SHEET_MANUAL
        with self.assertRaises(p.studio.Stop):
            p.verify_staged_main(p.ISSUE136.after,release)
        p.verify_staged_main(release.after,release)
        files = (*p.question.FILES,*release.common)
        before = p.runtime.source_at(release.before,files)
        reviewed = p.runtime.source_at(release.after,files)
        baseline,changes,planned = p.plan_update(zip_bytes(before),before,reviewed,release)
        self.assertEqual(baseline,release.baseline)
        self.assertEqual(set(changes),{'index.js','question-master.cjs','package.json','package-lock.json'})
        self.assertEqual(p.runtime.zip_contents(planned),reviewed)

    def test_before_merge_cannot_write(self):
        p = preflight
        for extra in (['--apply-approved','a'*64],['--disable-script-audience'],['rollback']):
            with patch('sys.argv',['guard','--sheet-owner','--before-merge',*extra]), \
                 patch.object(p,'fetch_main',side_effect=AssertionError('must stop before fetch')), \
                 patch('sys.stderr',new=io.StringIO()):
                with self.assertRaises(SystemExit) as error:
                    p.main()
                self.assertEqual(error.exception.code,2)

    def test_sheet_protection_recovery_only_changes_question_master_source(self):
        p = preflight
        release = p.SHEET_PROTECTION
        p.verify_staged_main(release.after,release)
        files = (*p.question.FILES,*release.common)
        before = p.runtime.source_at(release.before,files)
        after = p.runtime.source_at(release.after,files)
        self.assertEqual(p.plan_update(zip_bytes(before),before,after,release)[1],['question-master.cjs'])

    def test_verified_owner_release_pins_the_previous_protection_source(self):
        p = preflight
        release = p.SHEET_DRIVE_OWNER
        p.verify_staged_main(release.after,release)
        files = (*p.question.FILES,*release.common)
        before = p.runtime.source_at(release.before,files)
        after = p.runtime.source_at(release.after,files)
        self.assertEqual(p.plan_update(zip_bytes(before),before,after,release)[1],['question-master.cjs'])

    def test_inline_release_uses_reviewed_drive_owner_baseline_and_two_runtime_modules(self):
        p = preflight
        release = p.SHEET_INLINE
        p.verify_staged_main(release.after,release)
        files = (*p.question.FILES,*release.common)
        before = p.runtime.source_at(release.before,files)
        after = p.runtime.source_at(release.after,files)
        self.assertEqual(set(p.plan_update(zip_bytes(before),before,after,release)[1]),{'index.js','question-master.cjs'})

    def test_history_review_release_pins_inline_baseline_and_two_runtime_modules(self):
        p = preflight
        release = p.SHEET_REVIEW
        p.verify_staged_main(release.after,release)
        files = (*p.question.FILES,*release.common)
        before = p.runtime.source_at(release.before,files)
        after = p.runtime.source_at(release.after,files)
        self.assertEqual(set(p.plan_update(zip_bytes(before),before,after,release)[1]),{'index.js','question-master.cjs'})

    def test_history_readonly_only_replaces_question_master_on_the_review_runtime(self):
        p = preflight
        release = p.SHEET_HISTORY_READONLY
        p.verify_staged_main(release.after,release)
        files = (*p.question.FILES,*release.common)
        before = p.runtime.source_at(release.before,files)
        after = p.runtime.source_at(release.after,files)
        self.assertEqual(p.plan_update(zip_bytes(before),before,after,release)[1],['question-master.cjs'])

    def test_history_bulk_pins_the_readonly_history_baseline(self):
        p = preflight
        release = p.SHEET_HISTORY_BULK
        p.verify_staged_main(release.after,release)
        files = (*p.question.FILES,*release.common)
        before = p.runtime.source_at(release.before,files)
        after = p.runtime.source_at(release.after,files)
        self.assertEqual(set(p.plan_update(zip_bytes(before),before,after,release)[1]),{'index.js','question-master.cjs'})

    def test_publication_options_pins_the_bulk_approval_baseline(self):
        p = preflight
        release = p.SHEET_PUBLISH_OPTIONS
        p.verify_staged_main(release.after,release)
        files = (*p.question.FILES,*release.common)
        before = p.runtime.source_at(release.before,files)
        after = p.runtime.source_at(release.after,files)
        self.assertEqual(set(p.plan_update(zip_bytes(before),before,after,release)[1]),{'index.js','question-master.cjs'})

    def test_issue165_allows_only_the_pinned_successor_and_unchanged_addon(self):
        p = preflight
        p.verify_staged_main(p.ISSUE163.after,p.SHEET_PUBLISH_OPTIONS)
        p.verify_staged_main(p.ISSUE163.after,p.ISSUE163)
        original = p.runtime_tree
        later = p.ISSUE163.after
        trees = iter([{**original(later),b'unknown.cjs':b'drift'}])
        # The first read represents latest main; subsequent reads use the pinned trees.
        with patch.object(p,'runtime_tree',side_effect=lambda ref:next(trees,original(ref))):
            with self.assertRaisesRegex(p.studio.Stop,'レビュー済み'):
                p.verify_staged_main(later,p.SHEET_PUBLISH_OPTIONS)
        command = p.studio.command
        def altered_addon(*args):
            if args==('git','rev-parse',later+':apps-script/studio-manual'):
                return b'unknown-addon'
            return command(*args)
        with patch.object(p.studio,'command',side_effect=altered_addon):
            for release in (p.SHEET_PUBLISH_OPTIONS,p.ISSUE163):
                with self.assertRaisesRegex(p.studio.Stop,'Editor add-on'):
                    p.verify_staged_main(later,release)

    def test_issue165_archive_sequence_cannot_skip_or_downgrade(self):
        p = preflight
        publication, logic = p.SHEET_PUBLISH_OPTIONS, p.ISSUE163
        files = (*p.question.FILES,*publication.common)
        before = p.runtime.source_at(publication.before,files)
        after152 = p.runtime.source_at(publication.after,files)
        after163 = p.runtime.source_at(logic.after,(*files,*logic.added))
        with self.assertRaisesRegex(p.studio.Stop,'稼働ソース'):
            p.plan_update(zip_bytes(before),after152,after163,logic)
        baseline, changes, deployed152 = p.plan_update(zip_bytes(before),before,after152,publication)
        self.assertEqual(baseline,publication.baseline)
        self.assertEqual(set(changes),publication.files)
        self.assertEqual(p.runtime.zip_contents(deployed152),after152)
        baseline, changes, deployed163 = p.plan_update(deployed152,after152,after163,logic)
        self.assertEqual(baseline,logic.baseline)
        self.assertEqual(set(changes),logic.files)
        self.assertEqual(p.runtime.zip_contents(deployed163),after163)
        with self.assertRaisesRegex(p.studio.Stop,'後続'):
            p.plan_update(deployed163,before,after152,publication)
        with self.assertRaisesRegex(p.studio.Stop,'後続'):
            p.plan_update(zip_bytes({**before,'ronpyo-format.js':b'drift'}),before,after152,publication)
        with self.assertRaisesRegex(p.studio.Stop,'稼働ソース'):
            p.plan_update(zip_bytes({**before,'index.js':b'drift'}),before,after152,publication)


    def test_issue206_requires_reviewed_source_and_updates_only_three_files(self):
        p = preflight
        release = p.ISSUE206
        p.verify_staged_main(release.after, release)
        p.verify_staged_main(p.ISSUE211.after, release)
        with self.assertRaises(p.studio.Stop):
            p.verify_staged_main(p.ISSUE163.after, release)
        files = (*p.question.FILES, *release.common)
        before = p.runtime.source_at(release.before, files)
        after = p.runtime.source_at(release.after, (*files, *release.added))
        baseline, changes, archive = p.plan_update(zip_bytes(before), before, after, release)
        self.assertEqual(baseline, release.baseline)
        self.assertEqual(set(changes), {'index.js', 'question-master.cjs', 'sheet-republish.cjs'})
        self.assertEqual(p.runtime.zip_contents(archive), after)
        successor = p.runtime.source_at(p.ISSUE211.after, (*files, *release.added))
        with self.assertRaisesRegex(p.studio.Stop, '稼働ソース'):
            p.plan_update(zip_bytes(successor), before, after, release)
        with self.assertRaisesRegex(p.studio.Stop, '稼働ソース'):
            p.plan_update(zip_bytes({**before, 'index.js': b'drift'}), before, after, release)

    def test_issue211_rollout_changes_only_index_and_rejects_unreviewed_runtime(self):
        p = preflight
        release = p.ISSUE211
        p.verify_staged_main(release.after, release)
        with self.assertRaises(p.studio.Stop):
            p.verify_staged_main(p.ISSUE206.after, release)
        files = (*p.question.FILES, *release.common)
        before = p.runtime.source_at(release.before, files)
        after = p.runtime.source_at(release.after, files)
        baseline, changes, archive = p.plan_update(zip_bytes(before), before, after, release)
        self.assertEqual(baseline, release.baseline)
        self.assertEqual(changes, ['index.js'])
        self.assertEqual(p.runtime.zip_contents(archive), after)
        with self.assertRaises(p.studio.Stop):
            p.plan_update(zip_bytes({**before, 'sheet-republish.cjs': b'drift'}), before, after, release)

    def test_issue214_supports_ordered_rollout_without_unreviewed_runtime(self):
        p = preflight
        release = p.ISSUE214
        for stage in (p.ISSUE206, p.ISSUE211, release):
            p.verify_staged_main(release.after, stage)
        with self.assertRaises(p.studio.Stop):
            p.verify_staged_main(p.ISSUE211.after, release)
        files = (*p.question.FILES, *release.common)
        before = p.runtime.source_at(release.before, files)
        after = p.runtime.source_at(release.after, files)
        baseline, changes, archive = p.plan_update(zip_bytes(before), before, after, release)
        self.assertEqual(baseline, release.baseline)
        self.assertEqual(set(changes), release.files)
        self.assertEqual(p.runtime.zip_contents(archive), after)
        with self.assertRaises(p.studio.Stop):
            p.plan_update(zip_bytes({**before,'question-master.cjs':b'drift'}), before, after, release)

    def test_worksheet_sections_only_updates_the_three_reviewed_files_from_original_import(self):
        p = preflight
        release = p.WORKSHEET_SECTIONS
        p.verify_staged_main(release.after, release)
        p.verify_staged_main(release.after, p.ORIGINAL_IMPORT)
        with self.assertRaises(p.studio.Stop):
            p.verify_staged_main(release.before, release)
        files = (*p.question.FILES, *release.common)
        before = p.runtime.source_at(release.before, files)
        after = p.runtime.source_at(release.after, files)
        self.assertEqual(set(before), set((*p.question.FILES, *p.ORIGINAL_IMPORT.common, *p.ORIGINAL_IMPORT.added)))
        baseline, changes, archive = p.plan_update(zip_bytes(before), before, after, release)
        self.assertEqual(baseline, 'pre-worksheet-sections')
        self.assertEqual(set(changes), {'index.js','original-import.cjs','ronpyo-format.js'})
        self.assertEqual(p.runtime.zip_contents(archive), after)
        self.assertEqual(p.plan_update(archive, before, after, release)[1], [])
        for name in (*release.files,'generation-quota.cjs','question-master.cjs'):
            with self.assertRaises(p.studio.Stop):
                p.plan_update(zip_bytes({**before,name:b'drift'}), before, after, release)

    def test_quick_english_sheet_requires_reviewed_runtime_and_preserves_archive(self):
        p = preflight
        release = p.QUICK_ENGLISH_SHEET
        self.assertEqual(release.before, p.WORKSHEET_BOUNDARIES.after)
        p.verify_staged_main(release.after, release)
        p.verify_staged_main(release.after, p.WORKSHEET_BOUNDARIES)
        with self.assertRaises(p.studio.Stop):
            p.verify_staged_main(release.before, release)
        files = (*p.question.FILES, *release.common)
        previous = p.runtime.source_at(release.before, files)
        reviewed = p.runtime.source_at(release.after, (*files, *release.added))
        archive = zip_bytes({**previous, 'archive-member': b'preserve'})
        baseline, changes, planned = p.plan_update(archive, previous, reviewed, release)
        self.assertEqual(baseline, 'pre-quick-english-sheet')
        self.assertEqual(set(changes), {'index.js', 'question-master.cjs', 'quick-english-publish.cjs'})
        self.assertEqual(p.runtime.zip_contents(planned), {**reviewed, 'archive-member': b'preserve'})
        self.assertEqual(p.plan_update(planned, previous, reviewed, release),
                         ('quick-english-sheet', [], planned))
        with self.assertRaises(p.studio.Stop):
            p.plan_update(zip_bytes({**previous, 'index.js': b'unknown'}), previous, reviewed, release)

    def test_worksheet_boundaries_requires_writing_conditions_and_preserves_seasons(self):
        p = preflight
        release = p.WORKSHEET_BOUNDARIES
        p.verify_staged_main(release.after, release)
        p.verify_staged_main(release.after, p.WRITING_CONDITIONS)
        p.verify_staged_main(release.after, p.MATERIAL_SEASONS)
        with self.assertRaises(p.studio.Stop):
            p.verify_staged_main(p.WRITING_CONDITIONS.after, release)
        files = (*p.question.FILES, *release.common)
        before = p.runtime.source_at(release.before, files)
        after = p.runtime.source_at(release.after, (*files, *release.added))
        self.assertEqual(before['generation-quota.cjs'], after['generation-quota.cjs'])
        baseline, changes, archive = p.plan_update(zip_bytes(before), before, after, release)
        self.assertEqual(baseline, 'pre-worksheet-boundaries')
        self.assertEqual(set(changes), release.files)
        self.assertEqual(p.runtime.zip_contents(archive), after)
        self.assertEqual(p.plan_update(archive, before, after, release)[1], [])
        for name in ('material-lessons.js','index.js','original-import.cjs','ronpyo-format.js','generation-quota.cjs'):
            with self.assertRaises(p.studio.Stop):
                p.plan_update(zip_bytes({**before, name:b'drift'}), before, after, release)

    def test_writing_conditions_requires_material_seasons_and_preserves_quota(self):
        p = preflight
        release = p.WRITING_CONDITIONS
        p.verify_staged_main(release.after, release)
        p.verify_staged_main(release.after, p.MATERIAL_SEASONS)
        with self.assertRaises(p.studio.Stop):
            p.verify_staged_main(p.MATERIAL_SEASONS.after, release)
        files = (*p.question.FILES, *release.common)
        before = p.runtime.source_at(release.before, files)
        after = p.runtime.source_at(release.after, (*files, *release.added))
        self.assertEqual(before['generation-quota.cjs'], after['generation-quota.cjs'])
        baseline, changes, archive = p.plan_update(zip_bytes(before), before, after, release)
        self.assertEqual(baseline, 'pre-writing-conditions')
        self.assertEqual(set(changes), release.files)
        self.assertEqual(p.runtime.zip_contents(archive), after)
        self.assertEqual(p.plan_update(archive, before, after, release)[1], [])
        for name in ('material-lessons.js','index.js','generation-quota.cjs'):
            with self.assertRaises(p.studio.Stop):
                p.plan_update(zip_bytes({**before, name:b'drift'}), before, after, release)

    def test_material_seasons_requires_worksheet_sections_and_pins_the_shared_module(self):
        p = preflight
        release = p.MATERIAL_SEASONS
        p.verify_staged_main(release.after, release)
        p.verify_staged_main(release.after, p.WORKSHEET_SECTIONS)
        with self.assertRaises(p.studio.Stop):
            p.verify_staged_main(p.WORKSHEET_SECTIONS.after, release)
        files = (*p.question.FILES, *release.common)
        before = p.runtime.source_at(release.before, files)
        after = p.runtime.source_at(release.after, (*files, *release.added))
        self.assertEqual(before['generation-quota.cjs'], after['generation-quota.cjs'])
        baseline, changes, archive = p.plan_update(zip_bytes(before), before, after, release)
        self.assertEqual(baseline, 'pre-material-seasons')
        self.assertEqual(set(changes), release.files)
        self.assertEqual(p.runtime.zip_contents(archive), after)
        self.assertEqual(p.plan_update(archive, before, after, release)[1], [])
        for name in ('material-lessons.js','index.js','generation-quota.cjs'):
            with self.assertRaises(p.studio.Stop):
                p.plan_update(zip_bytes({**before, name:b'drift'}), before, after, release)

    def test_original_import_requires_issue251_and_pins_the_new_module(self):
        p = preflight
        release = p.ORIGINAL_IMPORT
        p.verify_staged_main(release.after, release)
        p.verify_staged_main(release.after, p.ISSUE251)
        with self.assertRaises(p.studio.Stop):
            p.verify_staged_main(p.ISSUE251.after, release)
        files = (*p.question.FILES, *release.common)
        before = p.runtime.source_at(release.before, files)
        after = p.runtime.source_at(release.after, (*files, *release.added))
        self.assertEqual(before['generation-quota.cjs'], after['generation-quota.cjs'])
        baseline, changes, archive = p.plan_update(zip_bytes(before), before, after, release)
        self.assertEqual(baseline, 'pre-ronpyo-original')
        self.assertEqual(set(changes), release.files)
        self.assertEqual(p.runtime.zip_contents(archive), after)
        self.assertEqual(p.plan_update(archive, before, after, release)[1], [])
        for name in ('original-import.cjs','index.js','generation-quota.cjs'):
            with self.assertRaises(p.studio.Stop):
                p.plan_update(zip_bytes({**before, name:b'drift'}), before, after, release)

    def test_issue227_verifies_release_source_and_updated_addon(self):
        p = preflight
        release = p.ISSUE227
        p.verify_staged_main(release.after, release)
        p.verify_staged_main(release.after, p.ISSUE214)
        with self.assertRaises(p.studio.Stop):
            p.verify_staged_main(p.ISSUE214.after, release)
        files = (*p.question.FILES, *release.common)
        before = p.runtime.source_at(release.before, files)
        after = p.runtime.source_at(release.after, files)
        _, changes, archive = p.plan_update(zip_bytes(before), before, after, release)
        self.assertEqual(set(changes), {'index.js','question-master.cjs'})
        self.assertEqual(p.runtime.zip_contents(archive), after)

    def test_owner_rollout_pins_source_and_requires_auth_only_configuration_before_writes(self):
        p = preflight
        p.verify_staged_main(p.SHEET_OWNER.after,p.SHEET_OWNER)
        files = (*p.question.FILES,*p.SHEET_OWNER.common)
        before = p.runtime.source_at(p.SHEET_OWNER.before,files)
        after = p.runtime.source_at(p.SHEET_OWNER.after,files)
        self.assertEqual(p.plan_update(zip_bytes(before),before,after,p.SHEET_OWNER)[1],['index.js'])
        projection = {'function':{'environmentVariables':{'MODEL':'gemini'}},
                      'runRevision':{'containers':[{'env':[{'name':'MODEL','value':'gemini'}]}]}}
        audience,uid = 'fixture.apps.googleusercontent.com','fixture-teacher-uid'
        with self.assertRaises(p.studio.Stop):
            p.owner_settings(projection,audience,uid,True)
        _,auth_only = p.owner_settings(projection,audience,uid,False)
        self.assertNotIn(p.SHEET_WRITES,auth_only['function']['environmentVariables'])
        with self.assertRaises(p.studio.Stop):
            p.owner_settings(auth_only,audience,'different',True)
        _,enabled = p.owner_settings(auth_only,audience,uid,True)
        self.assertEqual(enabled['function']['environmentVariables'][p.SHEET_WRITES],'true')
        self.assertEqual(p.owner_settings(enabled,None,None,False)[1],projection)

    def test_manual_activation_and_disable_only_change_the_audience(self):
        p = preflight
        key = p.SHEET_AUDIENCE
        settings = {
            'function':{'environmentVariables':{'MODEL':'gemini'},'secretEnvironmentVariables':['references']},
            'runRevision':{'containers':[{'env':[{'name':'MODEL','value':'gemini'}]}]},
            'functionIam':{'bindings':['same']},
        }
        audience = 'reviewed.apps.googleusercontent.com'
        current, enabled = p.audience_settings(settings,audience)
        self.assertIsNone(current)
        self.assertNotIn(key,settings['function']['environmentVariables'])
        self.assertEqual(enabled['function']['environmentVariables'][key],audience)
        self.assertEqual(enabled['functionIam'],settings['functionIam'])
        self.assertEqual(p.audience_settings(enabled,None),(audience,settings))
        enabled['runRevision']['containers'][0]['env'][-1]['value']='unexpected'
        with self.assertRaises(p.studio.Stop):
            p.audience_settings(enabled,None)

    def test_staged_cli_sequence_approval_and_reverse_rollback(self):
        p = preflight
        files = (*p.question.FILES,*p.ISSUE122.common)
        original = zip_bytes({**p.runtime.source_at(p.ISSUE122.before,files),'untouched':b'extra'})
        deployed = original
        revision = 12
        archives = {revision: original}

        def fetch_archive(client, fn):
            return archives[int(fn['buildConfig']['sourceProvenance']['resolvedStorageSource']['generation'])]

        def state(client):
            return [{'buildConfig':{'sourceProvenance':{'resolvedStorageSource':{'generation':str(revision)}}}},
                    {}, {'timeout':'90s'}]

        def submit(client, planned):
            nonlocal deployed, revision
            deployed = planned
            revision += 1
            archives[revision] = planned

        with tempfile.TemporaryDirectory() as tmp, ExitStack() as stack:
            for name, replace in {
                'Client': Mock(), 'snapshot': state, 'source_archive': fetch_archive, 'submit': Mock(side_effect=submit),
                'matching_runtime': lambda *args, **kwargs: {'revision':str(revision),'model':'gemini-3.6-flash',
                    'timeoutSeconds':90,'trafficPercent':100},
                'config_projection': lambda _: {'secrets':'unchanged'},
            }.items():
                stack.enter_context(patch.object(p.studio,name,replace))
            stack.enter_context(patch.object(p,'fetch_main',return_value=p.ISSUE128_MERGE))
            stack.enter_context(patch.object(p,'connection_status',return_value={}))

            def run(number, *args):
                output = io.StringIO()
                with patch('sys.argv',['preflight','--issue-'+str(number),'--receipt',str(Path(tmp)/str(number)),*args]), redirect_stdout(output):
                    p.main()
                return [json.loads(line) for line in output.getvalue().splitlines()]

            with self.assertRaisesRegex(p.studio.Stop,'稼働ソース'):
                run(124)
            with self.assertRaisesRegex(p.studio.Stop,'稼働ソース'):
                run(128)
            for number in (122,124,128):
                check, = run(number)
                self.assertEqual(check['runtimeSource'],f'pre-issue{number}')
                with self.assertRaisesRegex(p.studio.Stop,'照合値'):
                    run(number,'--apply-approved','0'*64)
                self.assertFalse((Path(tmp)/str(number)).exists())
                applied = run(number,'--apply-approved',check['preflightSha256'])
                self.assertTrue(applied[1]['sourceMatches'])
                self.assertTrue(applied[2]['publishedFileUnchanged'])
                again, = run(number,'--apply-approved',check['preflightSha256'])
                self.assertTrue(again[f'issue{number}Deployed'])
                self.assertEqual(again['sourceChanges'],[])
            self.assertEqual(p.runtime.zip_contents(deployed),
                             {**p.runtime.source_at(p.ISSUE128_MERGE,files),'untouched':b'extra'})
            with self.assertRaisesRegex(p.studio.Stop,'稼働ソース'):
                run(122,'rollback')
            for number in (128,124,122):
                rollback, = run(number,'rollback')
                restored = run(number,'rollback','--apply-approved',rollback['preflightSha256'])
                self.assertTrue(restored[1]['sourceMatches'])
            self.assertEqual(deployed,original)
            self.assertEqual(p.studio.submit.call_count,6)

    def test_pr113_checks_existing_run_and_function_deadlines(self):
        preflight.check_generation_headroom((None,None,{'timeout':'90s'}),{'timeoutSeconds':90})
        for timeout,seconds in [('60s',60),('90s',89),('89s',90),(None,90)]:
            with self.assertRaises(preflight.studio.Stop):
                preflight.check_generation_headroom((None,None,{'timeout':timeout}),{'timeoutSeconds':seconds})

    def test_pr116_adds_only_the_quota_module_and_can_restore_its_absence(self):
        release = preflight.PR116
        files = (*preflight.question.FILES,*release.added)
        previous = preflight.runtime.source_at(release.before,preflight.question.FILES)
        target = preflight.runtime.source_at(release.after,files)
        self.assertEqual(previous,preflight.runtime.source_at(preflight.PR113.after,preflight.question.FILES))
        original = zip_bytes({**previous,'untouched':b'archive member'})
        baseline, changes, planned = preflight.plan_update(original,previous,target,release)
        self.assertEqual((baseline,set(changes)),('pre-pr116',{'index.js','generation-quota.cjs'}))
        self.assertEqual(preflight.runtime.zip_contents(planned),{**target,'untouched':b'archive member'})
        self.assertEqual(preflight.plan_update(planned,previous,target,release),('pr116',[],planned))
        with self.assertRaises(preflight.studio.Stop):
            preflight.plan_update(zip_bytes({**previous,'generation-quota.cjs':b'unknown'}),previous,target,release)
        settings = {'secrets':'unchanged'}
        receipt = {'source':{'generation':'123'},'archiveSha256':hashlib.sha256(original).hexdigest(),
            'installedHash':preflight.question.content_hash(planned),
            'configurationHash':preflight.question.audit.digest(settings)}
        with patch.object(preflight.studio,'source_archive',return_value=original):
            restored = preflight.restore_plan(Mock(),receipt,planned,settings,previous,target,release)
        self.assertEqual(restored,original)
        self.assertNotIn('generation-quota.cjs',preflight.runtime.zip_contents(restored))

    def test_pr116_requires_timely_administrator_drain_attestation(self):
        now = datetime(2026,11,29,0,2,0,tzinfo=timezone.utc)
        preflight.require_generation_drain('2026-11-29T00:00:00Z',90,now)
        for paused_since,timeout in [(None,90),('2026-11-29T00:00:01Z',90),
            ('2026-11-29T00:00:00Z',120),('2026-11-29T00:03:00Z',90)]:
            with self.assertRaises(preflight.studio.Stop):
                preflight.require_generation_drain(paused_since,timeout,now)

    def test_issue120_keeps_gemini_and_quota_sources_byte_identical(self):
        release = preflight.ISSUE120
        files = (*preflight.question.FILES,*release.common)
        prior = preflight.runtime.source_at(release.before,files)
        reviewed = {**prior,'question-master.cjs':b'ID-based Sheets read'}
        archive = zip_bytes(prior)
        baseline, changes, planned = preflight.plan_update(archive,prior,reviewed,release)
        self.assertEqual((baseline,changes),('pre-issue120',['question-master.cjs']))
        self.assertEqual(preflight.runtime.zip_contents(planned),reviewed)
        self.assertEqual(release.model,'gemini-3.6-flash')
        with self.assertRaises(preflight.studio.Stop):
            preflight.plan_update(zip_bytes({**prior,'generation-quota.cjs':b'drift'}),prior,reviewed,release)

    def test_source_only_update_has_no_environment_update_mask(self):
        client=Mock()
        client.json.side_effect=[
            {'uploadUrl':'https://storage.googleapis.com/signed','storageSource':{'bucket':'mock'}},
            {'name':preflight.studio.PARENT+'/operations/mock'},
            {'done':True},
        ]
        preflight.studio.submit(client,self.archive)
        self.assertEqual(client.json.call_args_list[1].args,(
            preflight.studio.GCF+preflight.studio.FUNCTION+'?updateMask=buildConfig.source','PATCH',
            {'buildConfig':{'source':{'storageSource':{'bucket':'mock'}}}}))


if __name__ == '__main__':
    unittest.main()
