"""Optional standalone tool. Read one JSON request from stdin; never evaluate code."""
import sys,json,re
from decimal import Decimal,localcontext,ROUND_HALF_UP
def run(req):
    if set(req)!={'operation','values'}: raise ValueError('INPUT')
    v=req['values']
    if not isinstance(v,list) or not 1<=len(v)<=1000 or not all(isinstance(x,str) and re.fullmatch(r'-?[0-9]{1,24}(?:\.[0-9]{1,2})?',x) for x in v):raise ValueError('AMOUNT')
    a=list(map(Decimal,v));op=req['operation'];unit='CNY'
    with localcontext() as c:
        c.prec=80
        if op=='SUM': n=sum(a)
        elif op=='AVG': n=sum(a)/len(a)
        elif len(a)!=2:raise ValueError('ARITY')
        elif op=='SUB': n=a[0]-a[1]
        elif op in ('RATIO','GROWTH_RATE'):
            if a[1]<=0:raise ValueError('NONPOSITIVE_BASE')
            n=(a[0] if op=='RATIO' else a[0]-a[1])*100/a[1];unit='PERCENT'
        else:raise ValueError('FORMULA')
        n=n.quantize(Decimal('.01'),rounding=ROUND_HALF_UP)
        return {'unit':unit,'value':format(abs(n) if not n else n,'f')}
if __name__=='__main__':
    try:print(json.dumps(run(json.loads(sys.stdin.read(64000)))))
    except (ValueError,TypeError,KeyError,ArithmeticError):print('{"status":"REVIEW"}');sys.exit(1)
