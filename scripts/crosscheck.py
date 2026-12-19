"""Refit the JS ridge NB model with statsmodels and compare coefficients.

statsmodels' fit_regularized minimises  -loglik/n + alpha * ||b||^2 / 2  (L1_wt=0),
so the JS penalty (lambda/2)*||b||^2 on -loglik maps to alpha = lambda/n.
The intercept is unpenalised in both.
"""
import json, sys
import numpy as np
import statsmodels.api as sm

TOL = 1e-3
cases = json.load(open(sys.argv[1] if len(sys.argv) > 1 else "crosscheck/cases.json"))
worst_all = 0.0
for c in cases:
    X, y = np.array(c["X"]), np.array(c["y"])
    n = len(y)
    alpha = np.full(X.shape[1], c["lambda"] / n)
    alpha[0] = 0.0
    fam = sm.families.NegativeBinomial(alpha=1.0 / c["theta"])
    res = sm.GLM(y, X, family=fam).fit_regularized(alpha=alpha, L1_wt=0.0, maxiter=5000, cnvrg_tol=1e-12)
    diff = np.abs(np.asarray(res.params) - np.array(c["beta"]))
    worst = diff.max()
    worst_all = max(worst_all, worst)
    j = int(diff.argmax())
    print(f"lambda={c['lambda']:>8.2f} theta={c['theta']:.3f}  max|beta_js - beta_sm| = {worst:.2e}  ({c['names'][j]})")
print("PASS" if worst_all < TOL else "FAIL", f"(tolerance {TOL})")
sys.exit(0 if worst_all < TOL else 1)
