# Parish Health Explorer

Look up any of the 209 parishes in the Archdiocese of Detroit and see its finances,
attendance, sacraments, and building condition, using the numbers the archdiocese
itself published in its parish restructuring workbooks.

**Use it:** https://financeprofessormckee.github.io/Parish-Health-Explorer/

No login, no account, nothing about you is stored or tracked. Just type a parish
or city name and go.

## What's here

- **Find a parish**: search by name or city and get a scorecard: money in and
  out, cash and debt, repair costs, attendance, sacraments, how things have
  changed over the last decade, and a five-point checklist of financial and
  demographic warning signs. Every number is shown next to the archdiocese-wide
  typical value, so you can tell what's ordinary from what's unusual.
- **All 209**: every parish in one sortable, filterable table. Filter by
  planning area, finances, attendance, or how many warning flags a parish
  raises. Download the table you've built as a CSV.
- **Planning areas**: the archdiocese's 15 planning areas compared side by
  side.
- **About the numbers**: what each measure means, exactly what the warning
  flags do and don't tell you, and where the data could be imperfect.

## A word about the flags

The five-flag checklist is a plain count of published warning signs (ran a
deficit, worsening trend, more funerals than baptisms, a mostly empty building,
thin cash reserves), not a prediction about any parish's future. The "About the
numbers" tab in the tool says this too, and it's worth reading before drawing
conclusions from a high score.

## The series

This tool goes with a four-part Substack series on parish health in the
archdiocese:

1. [Opening the books on Detroit's parishes](https://financeprofessormckee.substack.com/p/opening-the-books-on-detroits-parishes)
2. [Where parishes are crying and where they are dying.](https://financeprofessormckee.substack.com/p/opening-the-books-on-detroits-parishes-c85)
3. [The $148 million deferred maintenance bill and the crisis of empty pews.](https://financeprofessormckee.substack.com/p/opening-the-books-on-detroits-parishes-936)
4. Part 4 (the at-risk ranking and this tool's official launch) — coming soon

## Where the numbers come from

The Archdiocese of Detroit published a 57-page workbook for each of its 209
parishes as part of its restructuring process. This tool pulls the comparable
figures out of all 209 and puts them in one place, so you can see your parish
next to the ones around it instead of buried in its own PDF.

Nothing here is estimated or modeled. Where a workbook left a figure blank,
this tool leaves it blank too.

## Checking the warning flags

Run `node tests/model-tests.cjs` from the repository root. It checks each parish's
stored flags against its figures and compares the scorecard total with the five
checklist answers shown for that parish.
