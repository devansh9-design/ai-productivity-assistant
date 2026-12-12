# Concept mapping review

`data/curation.json` (reviewed-patterns-v4) holds 181 problem mappings, all `reviewed` and planned. None are waiting for review.

## How to add or approve a mapping

A new mapping starts as `proposed`: the scheduler never plans it, and its concept is not offered as a target until at least one problem for the concept is reviewed. To approve a row, set its `confidence` to `reviewed` and its `source` to who reviewed it and when, then run the scheduler tests. A reviewed problem may only depend on reviewed problems, so approve prerequisites first or together. Reviewed estimates may not go below the floor for the problem's difficulty: easy 25, medium 40, hard 70 minutes (a test enforces this).

## Owner review, 2026-12-12

The 58 mappings added with the `dsa-taxonomy-v1` taxonomy were reviewed and approved (`source: owner-review-2026-12-12`). Each concept was checked against its problem, all are free (not premium), and every prerequisite was already reviewed or approved in the same batch. 18 estimates were below the floor the earlier 123 reviewed problems use and were raised to it; the Minutes column shows those as old → new.

| Family | Problem | Concept | Minutes | Prerequisites |
| --- | --- | --- | --- | --- |
| Arrays and hashing | leetcode:49 Group Anagrams | `canonical_key_grouping` | 35 → 40 | leetcode:242 Valid Anagram |
| Arrays and hashing | leetcode:128 Longest Consecutive Sequence | `hash_set_sequence_starts` | 45 | leetcode:217 Contains Duplicate |
| Arrays and hashing | leetcode:217 Contains Duplicate | `hash_set_membership` | 20 → 25 | — |
| Arrays and hashing | leetcode:238 Product of Array Except Self | `prefix_suffix_products` | 40 | — |
| Arrays and hashing | leetcode:242 Valid Anagram | `character_frequency_count` | 20 → 25 | — |
| Backtracking | leetcode:17 Letter Combinations of a Phone Number | `cartesian_product_backtracking` | 35 → 40 | — |
| Backtracking | leetcode:79 Word Search | `grid_path_backtracking` | 45 | — |
| Backtracking | leetcode:131 Palindrome Partitioning | `partition_backtracking` | 45 | leetcode:78 Subsets |
| Binary search trees | leetcode:108 Convert Sorted Array to Binary Search Tree | `balanced_bst_construction` | 25 | — |
| Binary search trees | leetcode:230 Kth Smallest Element in a BST | `bst_inorder_rank` | 30 → 40 | leetcode:94 Binary Tree Inorder Traversal |
| Binary search trees | leetcode:450 Delete Node in a BST | `bst_node_deletion` | 45 | leetcode:98 Validate Binary Search Tree |
| Binary trees | leetcode:100 Same Tree | `tree_structural_equality` | 20 → 25 | — |
| Binary trees | leetcode:114 Flatten Binary Tree to Linked List | `tree_flattening` | 40 | leetcode:144 Binary Tree Preorder Traversal |
| Binary trees | leetcode:337 House Robber III | `tree_state_dp` | 45 | leetcode:198 House Robber, leetcode:104 Maximum Depth of Binary Tree |
| Binary trees | leetcode:572 Subtree of Another Tree | `subtree_matching` | 35 | leetcode:100 Same Tree |
| Bit manipulation | leetcode:268 Missing Number | `xor_missing_value` | 20 → 25 | leetcode:136 Single Number |
| Data structure design | leetcode:380 Insert Delete GetRandom O(1) | `array_hash_random_set` | 40 | — |
| Data structure design | leetcode:981 Time Based Key-Value Store | `versioned_binary_search_store` | 40 | leetcode:35 Search Insert Position |
| Directed graphs and topological sort | leetcode:802 Find Eventual Safe States | `reverse_topological_safety` | 45 | leetcode:207 Course Schedule |
| Dynamic programming: grids, strings and intervals | leetcode:221 Maximal Square | `square_extension_dp` | 45 | leetcode:64 Minimum Path Sum |
| Dynamic programming: one dimension and knapsack | leetcode:309 Best Time to Buy and Sell Stock with Cooldown | `state_machine_dp` | 45 | leetcode:121 Best Time to Buy and Sell Stock |
| Dynamic programming: one dimension and knapsack | leetcode:354 Russian Doll Envelopes | `sorted_lis_reduction` | 70 | leetcode:300 Longest Increasing Subsequence |
| Dynamic programming: one dimension and knapsack | leetcode:474 Ones and Zeroes | `two_dimensional_knapsack` | 45 | leetcode:416 Partition Equal Subset Sum |
| Dynamic programming: one dimension and knapsack | leetcode:1235 Maximum Profit in Job Scheduling | `weighted_interval_dp` | 70 | leetcode:435 Non-overlapping Intervals, leetcode:35 Search Insert Position |
| Graph traversal | leetcode:399 Evaluate Division | `weighted_graph_ratio_search` | 45 | leetcode:1971 Find if Path Exists in Graph |
| Graph traversal | leetcode:847 Shortest Path Visiting All Nodes | `bitmask_state_bfs` | 70 | leetcode:994 Rotting Oranges |
| Graph traversal | leetcode:1971 Find if Path Exists in Graph | `graph_reachability` | 25 | — |
| Greedy | leetcode:678 Valid Parenthesis String | `greedy_range_balance` | 40 | leetcode:20 Valid Parentheses |
| Greedy | leetcode:846 Hand of Straights | `greedy_consecutive_grouping` | 40 | — |
| Heaps and priority queues | leetcode:621 Task Scheduler | `greedy_heap_scheduling` | 45 | — |
| Heaps and priority queues | leetcode:973 K Closest Points to Origin | `bounded_heap_selection` | 35 → 40 | leetcode:215 Kth Largest Element in an Array |
| Linked lists | leetcode:2 Add Two Numbers | `digit_carry_list_arithmetic` | 35 → 40 | — |
| Linked lists | leetcode:19 Remove Nth Node From End of List | `offset_two_pointer_removal` | 30 → 40 | — |
| Linked lists | leetcode:25 Reverse Nodes in k-Group | `k_group_reversal` | 70 | leetcode:206 Reverse Linked List |
| Linked lists | leetcode:138 Copy List with Random Pointer | `random_pointer_list_copy` | 45 | — |
| Linked lists | leetcode:143 Reorder List | `split_reverse_interleave` | 45 | leetcode:206 Reverse Linked List |
| Linked lists | leetcode:160 Intersection of Two Linked Lists | `pointer_switch_intersection` | 30 | — |
| Math and number theory | leetcode:172 Factorial Trailing Zeroes | `prime_factor_counting` | 25 → 40 | — |
| Math and number theory | leetcode:1979 Find Greatest Common Divisor of Array | `euclidean_gcd` | 15 → 25 | — |
| Matrices | leetcode:36 Valid Sudoku | `constraint_hash_validation` | 30 → 40 | — |
| Matrices | leetcode:289 Game of Life | `in_place_state_encoding` | 40 | — |
| Prefix sums | leetcode:303 Range Sum Query - Immutable | `prefix_sum_range_query` | 20 → 25 | — |
| Prefix sums | leetcode:304 Range Sum Query 2D - Immutable | `prefix_sum_2d` | 45 | leetcode:303 Range Sum Query - Immutable |
| Prefix sums | leetcode:560 Subarray Sum Equals K | `prefix_sum_hash_count` | 45 | leetcode:303 Range Sum Query - Immutable, leetcode:1 Two Sum |
| Range query structures | leetcode:307 Range Sum Query - Mutable | `fenwick_point_update_range_sum` | 60 | leetcode:303 Range Sum Query - Immutable |
| Range query structures | leetcode:315 Count of Smaller Numbers After Self | `fenwick_rank_counting` | 70 | leetcode:307 Range Sum Query - Mutable |
| Shortest paths | leetcode:1334 Find the City With the Smallest Number of Neighbors at a Threshold Distance | `floyd_warshall_all_pairs` | 45 | leetcode:743 Network Delay Time |
| Shortest paths | leetcode:1631 Path With Minimum Effort | `minimax_dijkstra` | 45 | leetcode:743 Network Delay Time |
| Sliding window | leetcode:424 Longest Repeating Character Replacement | `replacement_bounded_window` | 45 | leetcode:3 Longest Substring Without Repeating Characters |
| Sliding window | leetcode:567 Permutation in String | `fixed_frequency_window` | 40 | leetcode:242 Valid Anagram |
| String algorithms | leetcode:14 Longest Common Prefix | `character_column_scan` | 20 → 25 | — |
| String algorithms | leetcode:28 Find the Index of the First Occurrence in a String | `prefix_function_matching` | 45 | — |
| String algorithms | leetcode:187 Repeated DNA Sequences | `rolling_hash_substrings` | 35 → 40 | leetcode:217 Contains Duplicate |
| String algorithms | leetcode:459 Repeated Substring Pattern | `prefix_function_period` | 35 | leetcode:28 Find the Index of the First Occurrence in a String |
| Two pointers | leetcode:11 Container With Most Water | `two_pointer_area_maximization` | 40 | leetcode:167 Two Sum II - Input Array Is Sorted |
| Two pointers | leetcode:125 Valid Palindrome | `converging_pointer_validation` | 20 → 25 | — |
| Two pointers | leetcode:167 Two Sum II - Input Array Is Sorted | `sorted_two_pointer_pair` | 25 → 40 | leetcode:125 Valid Palindrome |
| Union-find and spanning trees | leetcode:721 Accounts Merge | `disjoint_set_grouping` | 45 | leetcode:547 Number of Provinces |

## Known gaps

These areas have no mapping at all and stay visible in `GET /v1/coverage`:

- **Segment trees with lazy propagation**: No reviewed problem mapped yet; the Fenwick mappings cover point updates only.
- **Suffix arrays and suffix automata**: Not mapped.
- **Network flow and bipartite matching**: Not mapped.
- **Heavy-light and centroid decomposition**: Not mapped.
- **Bitmask dynamic programming over subsets**: Only bitmask BFS is mapped; subset DP is not.
- **Digit dynamic programming**: Not mapped.
- **Computational geometry**: Not mapped.
- **Game theory**: Not mapped.
- **Probability and expected value**: Not mapped.
- **Modular inverses, combinatorics and CRT**: Only fast power, sieve, GCD and factor counting are mapped.
