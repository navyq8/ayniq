# AynIQ V3 • Person detection replay

Can a second model find more people without adding extra boxes? On 96 held-out images, the learned verifier found **seven people the baseline missed**, lost one that it found, and produced the same total number of extra boxes. There were 140 people that neither method detected.

![Each dot represents one of 240 labeled people. Stock SSD and V3 both found 92, V3 alone found 7, SSD alone found 1, and both missed 140.](results/comparison.svg)

## Try the experiment offline

Download and extract this repository, then open [index.html](index.html) in a desktop browser. Switch between stock SSD, a tuned threshold and the learned verifier. Move the slider to see the effect on precision and recall. **Reset cutoff** returns to the recorded setting for that method.

This demo replays detector output. It uses no camera, images, network calls or external packages. It contains the trained scoring layer and compact records for 190 candidate boxes. The image detector, feature encoder and training data stay outside this release.

For the command line, use Node.js 20 or newer from the repository root.

```sh
node app/benchmark.js
node --test
```

## What changed?

```mermaid
flowchart TD
  A["Image"] --> B["SSD MobileNet V2 proposes boxes"]
  B --> C["Detector score"]
  B --> D["MobileNet V3 encodes the crop"]
  D --> E["Project 1,024 features onto learned weights"]
  C --> F["Combine the two scores"]
  E --> F
  F --> G["Apply cutoff and match boxes to labels"]
```

The original experiment used a frozen SSD MobileNet V2 detector to propose boxes and a frozen MobileNet V3 Small encoder to describe each crop with 1,024 features. A logistic regression layer learned from 4,483 examples across 434 images. Each score combines a visual projection with the detector's own score.

```text
visual = dot(weights, normalized_crop_features)
score  = sigmoid(bias + visual + alpha × logit(detector_score))
```

Six fitted layers and four values of alpha were compared on a separate 96-image validation split. The selection rule maximized F1 while preserving at least as many matches as stock SSD. A second baseline used the same selection rule to tune the detector threshold alone.

| Method | Found | Extra boxes | Missed | Precision | Recall | F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Stock SSD | 93 | 23 | 147 | 80.17% | 38.75% | 52.25% |
| Threshold alone | 96 | 35 | 144 | 73.28% | 40.00% | 51.75% |
| **V3 verifier** | **99** | **23** | **141** | **81.15%** | **41.25%** | **54.70%** |

The verifier improved box F1 by **2.45 percentage points** in this run. Only eight labeled people changed outcomes. The small comparison leaves substantial uncertainty. Even at the selected cutoff, V3 missed 141 of 240 people. A verifier cannot recover a person for whom the first model never supplied a candidate box.

## How to check the result

- [Snapshot](results/snapshot.js) stores one row per image in the form `[labelCount, proposals]`. Each proposal contains the original score, the learned visual projection, a crowd flag and eligible label indices in descending order of intersection over union (IoU). All indices are local to one image. No pixels, feature vectors or identities are included.
- [Benchmark](app/benchmark.js) computes each score, ranks proposals and matches each one to the first unused eligible label at IoU ≥ 0.50. Unmatched boxes with at least half their area inside a crowd region are ignored. Other unmatched boxes count as extra detections.
- [Recorded counts](results/counts.csv) are the per-image totals from the original run. The tests compare all three methods against all 96 rows and verify the [trained weights](results/head.json) against their original SHA-256 digest. They also exercise the page controls in a simulated DOM and verify the chart. Rebuild it with `node app/chart.js > results/comparison.svg`.

The slider explores the held-out set. Picking a new cutoff here would require a fresh evaluation split before claiming an improvement. Replaying these summaries verifies scoring and matching, without rerunning the original model training or image inference.

## From boxes to events

A box match in a still image tells us little about the reliability of a video alert. Two additional modules from the V3 prototype test that distinction.

| Module | What it does |
| --- | --- |
| [Tracker](app/tracks.js) | Associates boxes using geometry and motion. Records time in a zone using temporary track numbers. Input timestamps are in milliseconds. |
| [Event scorer](app/evaluate.js) | Pairs entry and placement alerts with time labels, separates missed coverage from detector misses and penalizes duplicates. Input timestamps are in seconds. |

```js
const {score} = require('./app/evaluate.js');
const truth = [{type: 'enter', t: 2}, {type: 'enter', t: 8}];
const alerts = [{type: 'enter', t: 2.1}, {type: 'enter', t: 2.3}];
const gaps = [{start: 7, end: 9}];
const {overall} = score(truth, alerts, gaps, 10);
// One match, one duplicate and one event during the outage.
// System recall is 50%. Recall during monitored time is 100%.
```

The test suite checks crossings, jitter, expired tracks, coverage gaps and 500 seeded random event streams against an independent matching algorithm. Field reliability would require separate, consented recordings with independent event labels.

## Data and scope

The image experiment used the [COCO val2017 mini-500 subset](https://huggingface.co/datasets/LibreYOLO/coco-val2017-mini500) with 308 training, 96 validation and 96 test images, plus 126 labeled COCO128 training images. Model pretraining may have included related imagery. The holdout applies to fitting and selecting this verifier.

Source annotations by the [COCO Consortium](https://cocodataset.org/), Lin et al., *Microsoft COCO: Common Objects in Context*, ECCV 2014, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The public snapshot replaces the boxes with derived counts and matching relationships. These results use a custom box-matching rule. They do not measure official COCO average precision or live alert accuracy.
