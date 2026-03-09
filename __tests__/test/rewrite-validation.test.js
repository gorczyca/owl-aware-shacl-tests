import fs from 'fs'
import path from 'path'


import { execSync } from 'child_process'
import { describe, test, expect } from '@jest/globals'
// import {  } from 'child_process'

import { rewrite } from 'owl-aware-shacl/src/v2/rewrite'
// import { targetRewriting } from '../../src/targetRewritting'
import { cases } from '../cases'


// 

const OWL_FILE = 'owl.ttl'
const SHACL_FILE = 'shacl.ttl'
const PREFIXES_FILE = 'prefixes.ttl'


const ART = 'artifacts'
const RESULTS = path.join(ART, 'results')
fs.mkdirSync(RESULTS, { recursive: true })

const HERMIT_JFACT_JAR = path.join(process.cwd(), 'tools', 'realization-wrapper-hermit-jfact-1.0.jar')
const PELLET_JAR = path.join(process.cwd(), 'tools', 'realization-wrapper-pellet-1.0.jar')
const REASONERS = [
    { name: 'hermit', jar: HERMIT_JFACT_JAR, args: ['hermit'] },
    { name: 'jfact', jar: HERMIT_JFACT_JAR, args: ['jfact'] },
    { name: 'pellet', jar: PELLET_JAR, args: [] }
]
const SHACL_BIN = process.env.SHACL_CLI || 'shacl'

let totalCases = 0
let matchedCases = 0
let csvRows = []
let prettyRows = []


function findCases() {
    const caseFilter = process.env.CASE_FILTER?.trim()
    const candidateCases = caseFilter
        ? cases.filter(dir => dir.includes(caseFilter))
        : cases

    if (caseFilter && candidateCases.length === 0) {
        throw new Error(`CASE_FILTER='${caseFilter}' matched no test cases`)
    }

    const missing = []
    const validCases = candidateCases.filter(dir => {
        const hasOwl = fs.existsSync(path.join(dir, OWL_FILE))
        const hasShacl = fs.existsSync(path.join(dir, SHACL_FILE))

        if (!hasOwl || !hasShacl) {
            missing.push(`${dir} (missing ${!hasOwl ? OWL_FILE : SHACL_FILE})`)
            return false
        }
        return true
    })

    if (missing.length > 0) {
        throw new Error(
            `The following test case directories are missing required files:\n` +
            missing.map(m => ` - ${m}`).join('\n')
        )
    }

    return validCases
}

function stripPrefixes(ttl) {
    return ttl
        .split('\n')
        .filter(l => !/^\s*(?:@prefix|PREFIX|@base)\b/i.test(l))
        .join('\n')
}

function createMergedOntology(owlPath, aboxPath) {
    const baseTmp = path.join(process.cwd(), ART, '.tmp')
    fs.mkdirSync(baseTmp, { recursive: true })
    const tmpDir = fs.mkdtempSync(path.join(baseTmp, 'owlshacl-'))
    const merged = path.join(tmpDir, 'merged.ttl')

    const common = fs.readFileSync(PREFIXES_FILE, 'utf8')
    const owlBody = stripPrefixes(fs.readFileSync(owlPath, 'utf8'))
    const aboxBody = stripPrefixes(fs.readFileSync(aboxPath, 'utf8'))

    fs.writeFileSync(merged, `${common}\n\n${owlBody}\n\n${aboxBody}\n`)

    return { merged, cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true }) }
}

function runReasoner(mergedPath, outPath, reasoner) {
    // Run Java while keeping stdout and suppressing stderr (hide SLF4J warnings)
    const args = reasoner.args.length ? ` ${reasoner.args.join(' ')}` : ''
    execSync(`java --add-opens java.base/java.lang=ALL-UNNAMED -jar "${reasoner.jar}" "${mergedPath}" "${path.resolve(outPath)}"${args}`, {
        stdio: ['ignore', 'pipe', 'ignore']
    })
}



function parseConformsFromReport(rawTtl) {
    // fast check for sh:conforms true/false; assumes standard Jena SHACL output
    const m = rawTtl.match(/sh:conforms\s+(true|false)/)
    if (!m) throw new Error('Cannot find sh:conforms in SHACL report')
    return m[1] === 'true'
}

function runJenaShacl(dataPath, shapesPath) {
    const cmd = `"${SHACL_BIN}" v --shapes "${shapesPath}" --data "${dataPath}"`
    let raw = ''
    try {
        raw = execSync(cmd, { encoding: 'utf8' })
    } catch (e) {
        if (e.code === 'ENOENT') {
            throw new Error(`SHACL CLI not found. Set SHACL_CLI to the Apache Jena shacl binary (current: ${SHACL_BIN})`)
        }
        raw = (e.stdout && e.stdout.toString()) || (e.output?.[1] && e.output[1].toString()) || ''
        if (!raw.trim()) throw e
    }
    return { conforms: parseConformsFromReport(raw), raw }
}




describe('Target rewriting validation', () => {
    findCases().forEach(caseDir => {
        const caseName = path.basename(caseDir)
        const owlPath = path.join(caseDir, 'owl.ttl')
        const shaclPath = path.join(caseDir, 'shacl.ttl')
        const aboxFiles = fs.readdirSync(caseDir)
            .filter(f => f.startsWith('abox.') && f.endsWith('.ttl'))

        aboxFiles.forEach(aboxFile => {
            const aboxPath = path.join(caseDir, aboxFile)
            const expected = aboxFile.includes('.true.') // your naming convention

            test(`${caseName} - ${aboxFile}`, () => {
                const { merged, cleanup } = createMergedOntology(owlPath, aboxPath)
                try {
                    // 1. Baseline = reasoning + SHACL for each reasoner
                    const reasonerResults = []
                    for (const reasoner of REASONERS) {
                        const inferredPath = path.join(RESULTS, `${caseName}__${aboxFile}.${reasoner.name}.inferred.ttl`)
                        const t0 = performance.now()
                        runReasoner(merged, inferredPath, reasoner)
                        const tReason = (performance.now() - t0) / 1000

                        const t1 = performance.now()
                        const baseReport = runJenaShacl(inferredPath, shaclPath)
                        const tBase = (performance.now() - t1) / 1000

                        reasonerResults.push({
                            reasoner: reasoner.name,
                            conforms: baseReport.conforms,
                            tReason,
                            tShacl: tBase
                        })

                        fs.writeFileSync(
                            path.join(RESULTS, `${caseName}__${aboxFile}.${reasoner.name}.report.json`),
                            JSON.stringify(baseReport, null, 2)
                        )
                    }

                    // 2. Rewriting
                    const rewrittenPath = path.join(RESULTS, `${caseName}.rewritten.ttl`)
                    const t2 = performance.now()
                    rewrite(owlPath, shaclPath, rewrittenPath)
                    const tRewrite = (performance.now() - t2) / 1000

                    // 3. SHACL on rewritten shapes
                    const t3 = performance.now()
                    const rwReport = runJenaShacl(aboxPath, rewrittenPath)
                    const tRw = (performance.now() - t3) / 1000
                    const rwConforms = rwReport.conforms

                    fs.writeFileSync(
                        path.join(RESULTS, `${caseName}__${aboxFile}.rewritten.report.json`),
                        JSON.stringify(rwReport, null, 2)
                    )

                    // 4. Timings JSON
                    fs.writeFileSync(
                        path.join(RESULTS, `${caseName}__${aboxFile}.timings.json`),
                        JSON.stringify({
                            reasoners: reasonerResults.map(r => ({
                                reasoner: r.reasoner,
                                t_reason: +r.tReason.toFixed(6),
                                t_shacl: +r.tShacl.toFixed(6),
                                t_total: +(r.tReason + r.tShacl).toFixed(6)
                            })),
                            t_rewrite: +tRewrite.toFixed(6),
                            t_shacl_rewritten: +tRw.toFixed(6),
                            t_rewritten_total: +(tRewrite + tRw).toFixed(6)
                        }, null, 2)
                    )

                    // 5. Aggregate rows
                    for (const res of reasonerResults) {
                        const isMatch = res.conforms === rwConforms
                        if (isMatch) matchedCases += 1
                        totalCases += 1

                        csvRows.push([
                            caseName,
                            aboxFile,
                            expected,
                            res.reasoner,
                            res.conforms,
                            rwConforms,
                            isMatch,
                            res.tReason.toFixed(4),
                            res.tShacl.toFixed(4),
                            tRewrite.toFixed(4),
                            tRw.toFixed(4),
                            (res.tReason + res.tShacl).toFixed(4),
                            (tRewrite + tRw).toFixed(4)
                        ])

                        prettyRows.push({
                            case: caseName,
                            abox: aboxFile,
                            reasoner: res.reasoner,
                            expected,
                            baseline: res.conforms,
                            rewritten: rwConforms,
                            match: isMatch,
                            t_reason: +res.tReason.toFixed(4),
                            t_shacl_base: +res.tShacl.toFixed(4),
                            t_rewrite: +tRewrite.toFixed(4),
                            t_shacl_rw: +tRw.toFixed(4),
                            t_base_total: +(res.tReason + res.tShacl).toFixed(4),
                            t_rw_total: +(tRewrite + tRw).toFixed(4)
                        })

                        // soft-assert: record mismatch but don't fail the test run
                        if (process.env.STRICT === '1') {
                            expect(rwConforms).toBe(res.conforms)
                        }
                    }
                } finally {
                    cleanup()
                }
            })
        })
    })

    afterAll(() => {
        const csvPath = path.join(ART, 'analysis.csv')
        fs.writeFileSync(csvPath, [
            'case,abox,expected,reasoner,baseline_conforms,rewritten_conforms,match,t_reason,t_shacl_baseline,t_rewrite,t_shacl_rewritten,t_baseline_total,t_rewritten_total',
            ...csvRows.map(r => r.join(','))
        ].join('\n'))

        // Reduce noise in CI/local runs when QUIET=1
        if (process.env.QUIET !== '1') {
            console.table(prettyRows)
            console.log(`\nSummary: ${matchedCases}/${totalCases} cases matched`)
            console.log(`Failures: ${totalCases - matchedCases}`)
        }
    })
})
